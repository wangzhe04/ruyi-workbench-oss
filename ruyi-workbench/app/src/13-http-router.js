// One trusted host installation; the pure core owns fixed-code transport issuance.
const semanticRuntimeHostPorts = (() => {
// Resolve the packaged, portable lock only when a semantic client is requested.
// An explicit profile is useful for development and must supply its own pin.
function gemmaSettings() {
  const base = externalRoot();
  const directory = process.env.RUYI_SEMANTIC_GEMMA2_ROOT, pin = process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  const getOwnerRoot = () => paths.data;
  if (directory || pin) return {base, directory, pin, getOwnerRoot};
  const portable = path.join(base, 'resources', 'gemma2', 'portable-lock.json');
  let lock;
  try { lock = JSON.parse(fs.readFileSync(portable, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {base}; throw error; }
  function resolveMember(relative) {
    const file = path.resolve(base, relative);
    if (path.isAbsolute(relative) || !file.startsWith(path.resolve(base) + path.sep)) throw Error('semantic.invalid_package_member');
    return file;
  }
  for (const key of ['assetsRoot', 'runtimeRoot', 'workerFile']) lock[key] = resolveMember(lock[key]);
  for (const binding of [...lock.sourceBindings, ...lock.licenseBindings, lock.node]) binding.file = resolveMember(binding.file);
  const bytes = Buffer.from(JSON.stringify(lock)), digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const profile = path.join(fs.realpathSync(os.tmpdir()), 'ruyi-gemma2-' + digest);
  fs.mkdirSync(profile, {recursive:true, mode:0o700});
  if (fs.realpathSync(profile) !== profile) throw Error('semantic.invalid_profile_directory');
  const file = path.join(profile, 'asset-lock.json');
  if (!fs.existsSync(file)) {
    const staging = path.join(profile, crypto.randomUUID() + '.tmp');
    fs.writeFileSync(staging, bytes, {flag:'wx', mode:0o600});
    try { fs.linkSync(staging, file); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { fs.unlinkSync(staging); }
  }
  if (fs.realpathSync(file) !== file || !fs.readFileSync(file).equals(bytes)) throw Error('semantic.invalid_profile_lock');
  return {base, directory:profile, pin:digest, getOwnerRoot};
}

return SemanticRuntimeCore.installHost({
 enabled:async()=>process.env.RUYI_DISABLE_SEMANTIC!=='1'&&(await readConfig()).semanticRetrievalV1!==false,
 selectedMethod:()=>process.env.RUYI_DISABLE_SEMANTIC!=='1',
 gemma2Settings:gemmaSettings,
 selection:async()=>{const config=await readConfig(),id='gemma2';return {enabled:process.env.RUYI_DISABLE_SEMANTIC!=='1'&&config.semanticRetrievalV1!==false,id,signature:JSON.stringify([id,process.env.RUYI_SEMANTIC_GEMMA2_ROOT||'',process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256||''])};},
 policyDescriptor:value=>value?.modelId!=='embeddinggemma-2-text-q4'?value:{...value,policyReady:value.modelFingerprint===SemanticWindowPolicy.CONTRACT.modelFingerprint&&['session','memory','observation-snapshot','observation-message'].every(kind=>SemanticPolicyConsumers.has(kind))},
});
})();
Object.assign(SemanticRuntimeHooks,semanticRuntimeHostPorts);

// 150 U10：设置页语义开关那一行要看得见本地语义模型此刻的状态（修前只有搜索框下一句「暂不可用」）。
// 只读 descriptor —— 不起进程、不预热、不改冷却（/api/status 是开放读口，零副作用）。归成五个稳定态给前端
// （public/js/settings-catalog.js 的 SEMANTIC_RUNTIME_STATES 与这里同名同序），外加一个可选 reason：
//   off         开关关着，或宿主禁用（RUYI_DISABLE_SEMANTIC=1）
//   loading     还没起（cold）、在起、在预热、刚因配置/模型变化重起；首启（本进程还没有过预热好的 worker）超时也算这一态：
//               不进冷却，06hb 立刻有界重试（151 首启：descriptor 带 diagnosticCode semantic.startup_timeout 与 startupStage）
//   ready       模型已加载并预热过
//   cooldown    可用性失败（缺文件、进程观测前退出、预热失败、超时、工作进程退出）—— 06hb 的冷却退避（30 s 起倍增、
//               封顶 5 min）过了之后，【下一次用到语义检索的请求】才会再试（没有后台轮询），修好组件不必重启
//   unavailable 契约违例等（06hb startingFailure，要重启或修复）、清理未完成
// reason：assets_missing（组件文件缺失）/ assets_mismatch（组件与本版本记录的锁不一致，多见于升级后组件没跟上）。
// 06hb 的 legacy 后端在 worker 回 ready ok:false 时不保留工作进程给的码（descriptor 只剩 failed），那一种只能报 cooldown。
const SEMANTIC_STATUS_COOLDOWN_CODES = new Set(['semantic.owner_identity', 'semantic.invalid_pid', 'semantic.process_observer_unavailable',
  'semantic.warmup_unavailable', 'semantic.assets_unavailable', 'semantic.worker_exited', 'semantic.gemma2_profile_unavailable', 'semantic.startup_timeout',
  'unavailable', 'ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'ENOEXEC', 'UNKNOWN']);
// 每个码只落一个态：与锁不一致(SEMANTIC_STATUS_ASSETS_MISMATCH)不会自己好，一律报 unavailable，不进冷却集。
const SEMANTIC_STATUS_ASSETS_MISSING = new Set(['semantic.assets_unavailable', 'semantic.gemma2_profile_unavailable', 'ENOENT']);
const SEMANTIC_STATUS_ASSETS_MISMATCH = new Set(['semantic.gemma2_lock_integrity', 'semantic.gemma2_profile_contract', 'semantic.provider_source_integrity']);
const SEMANTIC_STATUS_LOADING = new Set(['cold', 'loading', 'warming', 'preparing', 'disabled', 'config-change', 'model-change', 'cancelled']);
function semanticRuntimeStatusView(config, descriptor, env = process.env) {
  if ((env && env.RUYI_DISABLE_SEMANTIC === '1') || !config || config.semanticRetrievalV1 === false) return { state: 'off' };
  const d = descriptor && typeof descriptor === 'object' ? descriptor : {};
  const code = typeof d.diagnosticCode === 'string' ? d.diagnosticCode : '';
  const reason = SEMANTIC_STATUS_ASSETS_MISMATCH.has(code) ? 'assets_mismatch' : SEMANTIC_STATUS_ASSETS_MISSING.has(code) ? 'assets_missing' : '';
  const withReason = state => (reason ? { state, reason } : { state });
  if (d.available === true && d.state === 'ready') return { state: 'ready' };
  if (SEMANTIC_STATUS_LOADING.has(d.state)) return { state: 'loading' };
  if (d.state === 'failed' || d.state === 'timeout' || d.state === 'fault') return withReason(!code || SEMANTIC_STATUS_COOLDOWN_CODES.has(code) ? 'cooldown' : 'unavailable');
  return withReason('unavailable');
}
function semanticRuntimeStatusNow(config) {
  try { return semanticRuntimeStatusView(config, typeof SemanticRuntimeHooks.descriptor === 'function' ? SemanticRuntimeHooks.descriptor() : null); }
  catch { return { state: 'unavailable' }; }
}

// Why a compaction did not work is said by the model or its provider, in words that differ every time: one code for it, those words stay as the detail.
// A fixed sentence has a code already (00-boot), and so has a refusal that is only a code.
function compactAnswer(result) {
  const why = result && result.ok === false && typeof result.error === 'string' ? result.error : '';
  if (!why || LEGACY_API_ERROR_CODES.has(why) || /^[a-z_]+(?:\.[a-z0-9_]+)+$/.test(why)) return result;
  return { ...result, error: { code: 'compact.failed', params: {}, message: why } };
}

// 118a-fix: 应用内手册阅读器的服务端事实源。
// 反模式治理:118a 的完成页只给了一行相对路径 + 「复制路径」,等于把用户推到文件管理器里自己找手册。
// 产品口径是「每件事都能在如意里做完」,所以手册改为应用内直接读:本端点只吐 markdown 原文,
// 前端用既有 marked + sanitizeNode 白名单管线渲染,不新增第二套解析器。
// 安全口径:docId 与 lang 都只在下面这张【源码写死】的白名单里查表,客户端字符串永不参与路径拼接,
// 因此不存在目录穿越面(id=../../.. 只会查不到表 -> 404)。
const HELP_DOC_FILES = Object.freeze({
  'user-guide': Object.freeze({ 'zh-CN': 'USER-GUIDE_CN.md', 'en-US': 'USER-GUIDE_EN.md' }),
  'admin-guide': Object.freeze({ 'zh-CN': 'ADMIN-GUIDE_CN.md', 'en-US': 'ADMIN-GUIDE_EN.md' }),
});
const HELP_DOC_LANGS = Object.freeze(['zh-CN', 'en-US']);
// Single byte range for attachment downloads (raw and sealed share the parser).
// Unknown units, multi-ranges and unsatisfiable bounds return null so callers
// answer 416 with `bytes */size` instead of serving the whole body.
function singleByteRange(header, total) {
  const parsed = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!parsed || !Number.isSafeInteger(total) || total < 1) return null;
  const [, from, to] = parsed;
  let start = -1, end = -1;
  if (from === '' && to === '') return null;
  if (from === '') { const suffix = Number(to); if (!Number.isSafeInteger(suffix) || suffix <= 0) return null; start = Math.max(0, total - suffix); end = total - 1; }
  else {
    start = Number(from); end = to === '' ? total - 1 : Number(to);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
    end = Math.min(end, total - 1); if (end < start || start >= total) return null;
  }
  return { start, end };
}
// 手册体量在 30~60KB 量级;512KB 上限只是防止有人把巨型文件放进 docs/manuals 后一次性灌进浏览器。
const HELP_DOC_MAX_BYTES = 512 * 1024;

// 手册目录。发布件把 docs/ 放在 Ruyi.exe 同级(externalRoot),源码运行时是 <repo>/ruyi-workbench/docs。
// 与 staticBase() 同一口径:先看外部目录,不存在则回落打包内相对路径。
function helpDocsDir() {
  const ext = path.join(externalRoot(), 'docs', 'manuals');
  try { if (fs.existsSync(ext)) return ext; } catch { /* 探测失败按不存在处理 */ }
  return path.join(__dirname, '..', 'docs', 'manuals');
}

// 标题取正文第一个一级标题;取不到就用文件名兜底(阅读器抬头永远有字)。
function helpDocTitle(markdown, fallback) {
  const line = String(markdown || '').split(/\r?\n/).find(l => /^#\s+\S/.test(l));
  return line ? line.replace(/^#\s+/, '').trim() : String(fallback || '');
}

// 118d: 「如意替你打开」的真动作通道。产品红线是不给路径让用户自己去文件管理器里找,
// 所以「打开数据目录 / 日志目录 / 工作文件夹 / 手册目录」由服务端直接把资源管理器开出来。
// 安全口径:请求只能传下面这张【源码写死】的枚举 key。绝对路径全部由服务端常量(paths.*)、
// 手册目录解析或当前会话的 cwd 推导,客户端字符串永不参与拼路径、也永不进 spawn 的 argv;
// 执行沿用 /api/file/reveal 的 DesktopShell.revealInExplorer(路径经环境变量交给 PowerShell 助手,
// 零 shell 拼接,且能把窗口提到前台 : 后台服务直接 spawn explorer 会开在浏览器后面)。
const OPEN_PATH_TARGETS = Object.freeze(['data', 'logs', 'workspace', 'manuals']);

// 118d: 应用内看日志。不是所有环境都有图形外壳(远程桌面/受控终端/精简部署),「打开日志目录」不能是
// 唯一出路,所以再给一条只读的尾部读取通道。日志文件名由服务端按当天日期自己生成,请求只能给行数。
// 枚举 -> 绝对目录。data/logs 是 00-boot 的 paths 常量,manuals 复用手册阅读器的同一份目录解析,
// workspace 取当前会话 cwd;取不到就让调用方报 400,绝不去猜一个目录打开。
function openPathTargetDir(target, session) {
  if (target === 'data') return paths.data;
  if (target === 'logs') return paths.logs;
  if (target === 'manuals') return helpDocsDir();
  if (target === 'workspace') return String((session && session.cwd) || '');
  return '';
}

// 118c: 启动体验。两件用户看得见的事,都通过 GET /api/status 的【一个】只读字段 startNotice 上线:
//   ① 上一次启动【失败】过 -- 失败时把人话写进 <data>/last-start-error.json,下一次成功启动读出来、
//      交给前端顶部条,读完立刻删文件(所以它天然是一次性的,不会反复骚扰)。
//   ② 本次启动【改用了别的端口】 -- 原端口被非工作台进程占着,自动往后找到第一个能用的。
// 选 /api/status 而不是新开一条路由:前端 boot 本来就必调 status,零新增路由、零新增鉴权判定点,
// route-inventory 不动;两个字段都是进程内常量派生,不读盘、不做任何探测。
const LAST_START_ERROR_FILE = 'last-start-error.json';
// 端口自动改用的搜索宽度:原端口 +1 .. +9。够覆盖「本机同时开了几个自建服务」的现实场景,
// 又不会在真的全被占满时无限试下去(之后只再试几个固定端口和一个系统端口,见 listenOnNextFreePort)。
const PORT_FALLBACK_SPAN = 9;
const PORT_FALLBACK_FAR = Object.freeze([18765, 28765, 38765]);
// 只认这三类:端口拿不到 / 数据目录写不进 / 其它启动异常。文件里出现别的 kind 一律当作损坏丢弃。
const START_ERROR_KINDS = Object.freeze(['port-unavailable', 'data-dir-unwritable', 'startup-failed']);
const START_NOTICE = { lastError: null, portFallback: null, formerBots: null };

// 3.3: the QQ and Feishu bots are gone. Nothing of them is deleted: whoever had one reads in the same bar where the messages and
// the keys lie, until the bar is closed there (the page remembers that). null = there never was a bot.
async function formerBots() {
  const read = async file => { try { return safeJsonParse(await fsp.readFile(file, 'utf8'), {}) || {}; } catch (error) { return error?.code === 'ENOENT' ? null : {}; } };
  const file = path.join(paths.data, 'external-bots', 'state-v1.json'), state = await read(file), kept = await read(path.join(paths.data, 'external-bot-credentials.json'));
  const plain = Array.isArray(state?.connections), messages = plain && Array.isArray(state.items) ? state.items.length : 0;
  const had = state !== null && (!plain || state.connections.length + messages > 0), keys = kept !== null && (!Array.isArray(kept.records) || kept.records.some(row => row?.present?.length));   // 清空过的记录还在,present 是空的
  return had || keys ? { file: had ? file : '', keys, ...(plain ? { connections: state.connections.length, messages } : {}) } : null;
}

// 「怎么办」一句话。刻意不给命令行、不给要用户自己去开的路径:能在如意里做的事就指向如意里的入口。
function startErrorNextText(kind) {
  if (kind === 'port-unavailable') return '先关掉占着这些端口的那个程序(常见是另一个本机服务),再启动一次如意。';
  if (kind === 'data-dir-unwritable') return '磁盘可能满了,或者数据文件夹被安全软件锁住了。腾出一些空间后再启动一次如意。';
  return '再启动一次通常就好。如果一直起不来,在「帮助 → 查看日志」里把最后几行发给支持人员。';
}

// 失败落盘。best-effort:数据目录本身写不进时这一步当然也会失败,那就只剩 console 输出 --
// 这正是「数据目录不可写」这一类的诚实下限,绝不假装记下了。
async function writeStartError(kind, message) {
  const safeKind = START_ERROR_KINDS.includes(kind) ? kind : 'startup-failed';
  try {
    await fsp.mkdir(paths.data, { recursive: true });
    await atomicWriteJson(path.join(paths.data, LAST_START_ERROR_FILE), {
      at: nowIso(),
      kind: safeKind,
      message: String(message || '').slice(0, 800),
      next: startErrorNextText(safeKind),
    });
  } catch { /* 记不下就算了:失败信息此刻已经在 console 上 */ }
}

// 读出并删除。返回归一化后的记录(或 null)。删除放在读之后、判定之前:即使内容坏了也要清掉,
// 否则一份损坏的文件会永远赖在数据目录里。
async function consumeStartError() {
  const file = path.join(paths.data, LAST_START_ERROR_FILE);
  let raw = null;
  try { raw = safeJsonParse(await fsp.readFile(file, 'utf8'), null); } catch { raw = null; }
  try { await fsp.unlink(file); } catch { /* 没有这份文件是最常见的情况 */ }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = String(raw.kind || '');
  if (!START_ERROR_KINDS.includes(kind)) return null;
  logEvent({ kind: 'last_start_failed', startError: kind, failedAt: String(raw.at || ''), message: String(raw.message || '').slice(0, 800) });   // 提示条让人把日志最后几行发给支持人员:得真在日志里
  return {
    at: String(raw.at || ''),
    kind,
    message: String(raw.message || '').slice(0, 800),
    next: String(raw.next || '').slice(0, 800) || startErrorNextText(kind),
  };
}

// 两个入口都锁定注册表解析出的来源，绝不信任来参的 source。
function sessionSkillRecords(registry, skills) {
  const byId = new Map(registry.filter(e => e.kind === 'skill').map(e => [e.id, e]));
  const cleaned = [];
  for (const raw of (Array.isArray(skills) ? skills : [])) {
    const id = String((raw && typeof raw === 'object') ? (raw.id || '') : (raw || '')).trim();
    const entry = byId.get(id);
    if (!entry) continue;
    byId.delete(id);
    cleaned.push({ id, source: entry.source || '' });
    if (cleaned.length >= 8) break;
  }
  return cleaned;
}

// 第 116 波 116-2e:POST /api/session/skills 的核心,零行为抽出为 setSessionSkillsCore。
// 为什么抽:`steward_skill_toggle`(§3.5「内容管理」行)必须与路由【共用同一段判据】—— 校验 id 在
// 注册表里存在且 kind==='skill'、去重、截 8、来源锁定(P2-2 防调包)、活动回合同步(P2-3 防被回合
// 收尾覆盖)。管家另写一份等于第二套语义,迟早两边打架。
// 返回 { ok:true, skills } 或 { ok:false, error:'session not found' }(路由把它翻成 404;
// 管家工具把它翻成 not_found 稳定信封)。
async function setSessionSkillsCore(sessionId, skills) {
  const session = await loadSession(String(sessionId || '')).catch(() => null);
  if (!session) return { ok: false, error: 'session not found' };
  const config = await readConfig();
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace);
  // 技能库读不出来就不改这条会话:修前当成「一个技能也没有」,用户勾上的全被清空,还回 ok:true。
  const unreadable = new Set();
  const registry = await loadSkillRegistry(cwd, config, undefined, false, unreadable).catch(error => {
    throw /^(?:work_data|privacy\.)/.test(String(error?.code || '')) ? error
      : Object.assign(new Error('技能列表现在读不出来，这条线程选的技能没有改动；请过一会儿再试。'), { code: 'skills.list_unreadable', apiCode: 'skills.list_unreadable', statusCode: 503, cause: error });
  });
  // 早已选上、此刻只是文件被占着的技能照样算在:页面把它一起送来了,漏掉它就等于替用户取消。
  const held = (session.skills || []).filter(s => s?.id && (unreadable.has(s.id) || unreadable.has('*')) && !registry.some(e => e.kind === 'skill' && e.id === s.id)).map(s => ({ kind: 'skill', id: s.id, source: s.source }));
  const requested = sessionSkillRecords([...registry, ...held], skills);
  // 在 mutateSession 的最新快照上应用更新，避免撤回期间静默丢失选择。
  // 已启用的 id 保留服务端记录的来源。勾选另一项不能同时授权同名覆盖项，须先取消再启用。
  let written;
  try {
    written = await mutateSession(session.id, fresh => {
      const pinned = new Map((fresh.skills || []).filter(s => s?.source).map(s => [s.id, s.source]));
      fresh.skills = requested.map(s => ({ id: s.id, source: pinned.get(s.id) || s.source }));
    }, { writer: 'session_skills' });
  }
  catch (error) {
    if (error && error.code === 'session.rewound_during_write') return { ok: false, error: error.code, status: 409 };
    throw error;
  }
  if (!written.session) return { ok: false, error: 'session not found' };
  const cleaned = written.session.skills;
  // P2-3: 若该会话正有活动回合(内存另持一份 session 快照),同步把新启用集写进该活动 session,避免回合收尾整体
  // saveSession 覆盖本次变更(与两个 turn 函数收尾前的磁盘合并互为兜底)。
  { const reg = activeChildren.get(session.id); if (reg && reg.session && reg.session !== written.session) reg.session.skills = cleaned; }
  return { ok: true, skills: cleaned };
}

// 架构还债批 2 B2:POST /api/config 的落盘与全部副作用 applyConfigPatch 搬到 06k-config-patch.js(配置域),本文件只剩 body 解析与错误翻译。

// 代理模式 v2:MCP 子进程(Claude/Kimi)的 wait_agents / agent_result 回环。鉴权同 launch(body.token = 进程 token,
// 01b 登记为 body-token),handler 内另接受 UI 头 token(管理面/测试直调)。终态信封在此登记已读 —— 这次返回就是
// 投递,后续回合不再重复注入;活回合在跑就登记在它的内存会话上(回合结束落盘),否则读-改-存一次。
async function agentWorkflowLoopbackRoute(req, res, kind) {
  const body = await readJsonBody(req);
  if (!(tokenMatches(body.token) || tokenOk(req))) return send(res, json({ ok: false, error: 'bad token' }, 403));
  return send(res, await CliBusinessHooks.agentResult(body, kind));
}
// Read the exact bytes shown for a restore. The limit applies even if an editor
// grows or replaces the file after the initial stat.
async function readCheckpointDiffCurrent(file, limit) {
  let handle, initial;
  const unavailable = {state:'unavailable',bytes:null,content:null};
  const same = (a,b) => ['dev','ino','size','mtimeNs','ctimeNs'].every(key => a[key] === b[key]);
  try {
    initial = await fsp.lstat(file,{bigint:true});
    if (!initial.isFile() || initial.isSymbolicLink()) return unavailable;
    if (initial.size > BigInt(limit)) return {state:'file',bytes:Number(initial.size),content:null};
    handle = await fsp.open(file,'r');
    if (!same(initial,await handle.stat({bigint:true}))) return unavailable;
    const content = Buffer.alloc(Number(initial.size));
    let offset = 0;
    while (offset < content.length) {
      const {bytesRead} = await handle.read(content,offset,content.length-offset,offset);
      if (!bytesRead) return unavailable;
      offset += bytesRead;
    }
    if (!same(initial,await handle.stat({bigint:true})) || !same(initial,await fsp.lstat(file,{bigint:true}))) return unavailable;
    return {state:'file',bytes:content.length,content};
  } catch (error) {
    return !initial && error.code === 'ENOENT' ? {state:'missing',bytes:0,content:null} : unavailable;
  } finally { if (handle) await handle.close(); }
}

// The file a preview asks for, or nothing if the path is not complete.
// 3.2:恢复或搬过数据之后,旧对话里写的仍是图片从前的完整路径;换成现在数据文件夹里的同一个文件(13bo current)。
// 先按原样问:从前的路径可能是另一种系统的写法(Linux 上的 C:\…),本机的规则认不出它是完整路径。
async function previewTarget(rawPath, relativeToSession, session, config) {
  // 回答里写的相对路径按这条会话的工作文件夹算(与 /api/file/reveal 的 relativeToSession 同一口径)。
  const base = relativeToSession && !/^[a-z]:/i.test(rawPath) ? session?.cwd || (session && config.defaultWorkspace) || '' : '';
  const former = await DataBackupHooks.current?.(rawPath);
  if (former || !path.isAbsolute(rawPath) && !path.isAbsolute(base)) return former || '';
  const asked = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(base, rawPath);
  return await DataBackupHooks.current?.(asked) || asked;
}
// runSessionTurn 在 onStart 前拒绝策略未确认、管家专用会话（116-3 A2）和其他入口持有的回合（117s-G）：响应头还没发，回一条正经的 4xx。
async function openTurn(res, open) {
  try { return await open(); } catch (error) {
    if (!res.headersSent && error?.code === 'privacy.policy_unavailable') return send(res, apiFailure(error.code, {}, error.code, 409));
    if (error?.code === 'STEWARD_SESSION_FORBIDDEN') return send(res, apiFailure('steward.forbidden', {}, String(error.message || 'forbidden'), 403));
    if (error?.code === 'SESSION_TURN_BUSY_ELSEWHERE') {
      return send(res, apiFailure('session.turn_busy_elsewhere', { turnSource: String(error.turnSource || '') },
        String(error.message || 'the session is running a turn started elsewhere'), 409));
    }
    throw error;
  }
}

// What a person sees first does not need the paths of the command line programs: the list, a thread, the state of the program.
// These readings do not wait for `claude --version` and `kimi --version` (0.8 to 4.7 s after a start); everything else does.
const SEEN_FIRST = new Set(['/api/status', '/api/sessions', '/api/missions']);   // the column on the left is drawn from /api/missions
function serveApi(req, res, pathname) {
  const first = req.method === 'GET' && SEEN_FIRST.has(pathname.replace(/^(\/api\/sessions)\/[^/]+$/, '$1'));   // the list, and one thread of it
  return first && bootCliPathProbesPending() ? runWithProvisionalCliPaths(() => handleApi(req, res, pathname)) : handleApi(req, res, pathname);
}
async function handleApi(req, res, pathname) {
  // --- auth gate ---
  // The MCP child authenticates /api/permission/request with its own body token (checked there).
  // Every other state-changing route must be same-origin (blocks browser CSRF). The tool-exec and
  // config routes additionally require the injected UI token (blocks other local processes).
  // 第33波:声明式 auth 路由表 deny-by-default(替换原 needsToken/uiMutatingRoute/uiReadRoute 三条 OR 链)。
  // authorizeRoute 按 ROUTE_AUTH 表 first-match 判定 open/origin/token/token-browser/body-token;未匹配 -> 拒(403)。
  // 14 处 handler 内 tokenOk 自查保留作纵深;Host 门在 HTTP handler 顶层 hostAllowed(全请求含 GET 与 serveStatic)。
  const authErr = authorizeRoute(req, req.method, pathname);
  if (authErr) {
    const code = authErr === 'missing or invalid workbench token' ? 'auth.token_invalid'
      : authErr === 'cross-origin request rejected' ? 'auth.origin_rejected'
        : authErr === 'remote client not allowed' ? 'auth.remote_denied' : 'auth.denied';
    return send(res, apiFailure(code, {}, authErr, 403));
  }

  // 3.2:备份的进度与取消在停收新活时也要答得上来,所以排在维护闸之前(13bp 自己不进闸)。
  if (typeof DataBackupHooks.handle === 'function' && await DataBackupHooks.handle(req, res, pathname)) return;
  if (typeof WorkDataSetupHooks !== 'undefined' && WorkDataSetupHooks.handle && await WorkDataSetupHooks.handle(req, res, pathname)) return;
  if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.closing?.()&&typeof WorkDataSetupHooks.bypasses==='function'&&!WorkDataSetupHooks.bypasses(req,pathname))DesktopLifetimeHooks.admit();
  if (typeof WorkDataSetupHooks !== 'undefined' && WorkDataSetupHooks.runHttp && !WorkDataSetupHooks.bypasses(req, pathname) && !WorkDataMaintenanceHooks.entered('http')) return WorkDataSetupHooks.runHttp(req, pathname, () => handleApi(req, res, pathname));

  if (pathname === '/api/mcp/internal/request' && await InternalMcpHooks.handle(req, res, pathname)) return;
  if (req.method === 'POST' && pathname === '/api/memory-cli' && typeof MemoryCliHooks.handle === 'function'
    && await MemoryCliHooks.handle(req, res, pathname)) return;
  if (typeof PrivacyCore !== 'undefined' && typeof PrivacyCore.configHooks.handleApiRoutes === 'function' && await PrivacyCore.configHooks.handleApiRoutes(req, res, pathname)) return;

  if (req.method === 'POST' && pathname === '/api/bootstrap') {
    // 47c(S1):浏览器拿 token 的【唯一】通道(HTML 不再明文下发)。auth=open -> 顶层 host 门已挡 rebinding
    // (Host=攻击域 -> 403),信任面与旧 GET / 明文下发完全等同;非浏览器(curl/node)亦同旧规可得。
    // 不查 Origin:'open' 级本就允许 loopback 非浏览器,浏览器同源(Host=loopback)也放行,跨站 rebinding 已被 host 门拦。
    // 安全走查 S13(纵深):authorizeRoute 已对非本机对端拒掉这条路由;这里再核一次对端地址,别让以后改鉴权表的人把它放开。
    if (!requestIsLoopback(req)) return send(res, apiFailure('auth.remote_denied', {}, 'remote client not allowed', 403));
    return send(res, json({ ok: true, token: RUNTIME.token || '' }));
  }
  if (req.method === 'GET' && pathname === '/api/status') {
    const config = await readConfig();
    const statusQuery = new URL(req.url, 'http://127.0.0.1').searchParams;
    let conversationConfig = config;
    try {
      const requestedSessionId = safeSessionId(statusQuery.get('sessionId') || '');
      if (requestedSessionId) {
        // 开放读口只读会话头(02 readSessionRouteHead 头注):不装载、不回写。
        const statusHead = await readSessionRouteHead(requestedSessionId);
        if (statusHead) conversationConfig = configForSessionEngineRoute(config, statusHead);
      }
    } catch { /* status without a valid session keeps the global new-session default */ }
    const conversationStatus = {
      contextWindowResolved: await (async () => {
        const p = activeOpenAiProvider(conversationConfig);
        if (!p) {
          const meta = await agentConversationContextMeta(conversationConfig, null);
          return { value: meta.contextWindow, source: meta.contextWindowSource, engine: 'agent', agentCliType: meta.contextAgentCliType, provider: '', model: String(conversationConfig.model || '') };
        }
        const model = p ? String(p.model || (p.models && p.models[0] && p.models[0].id) || '').trim() : '';
        const manual = configuredConversationWindow(conversationConfig, 'openai', p.id, model);
        if (manual) return { value: manual, source: 'manual', provider: p.id, model };
        const r = resolveContextWindow(p, model);
        // 45f 对抗轮 P3-5:窗口学习生效时如实展示 —— 否则用户看到「才用一半就压缩」会对不上账。
        const cap = p ? learnedWindowCap(p, model) : 0;
        return { value: cap ? Math.min(r.value, cap) : r.value, source: cap && cap < r.value ? 'learned' : r.source, provider: p ? p.id : '', model, learnedCap: cap || undefined };
      })(),
      models: await agentCliAdapter(conversationConfig.agentCliType).modelCatalog.offline(conversationConfig), // instant offline list for the requested conversation route (per-CLI adapter, 05)
    };
    if (statusQuery.get('view') === 'conversation') return send(res, json({ ok: true, ...conversationStatus }));
    // 128f-③(48 号文 §2-c):桌面组件的 Python 探测还在飞(缓存冷)时,本路由【不等、也不走同步探针】——
    // 健康项报 preparing、desktopMcp 报 probing、mcpConfigPath 只回路径;前端见 probing 自己有界跟进。
    // 修前这里三处 await 预热:Full 包首个 /api/status 实测 8.7–8.9 s,整个界面跟着等内嵌 Python 导入 FastMCP。
    const desktopPending = desktopMcpDetectionPending(config);
    const { health, manifest, agentCliSearching } = await computeHealth(config, { desktopPending, waitForCli: false });
    return send(res, json({
      ok: true,
      app: APP_NAME,
      version: VERSION,
      configSchema: CONFIG_SCHEMA, // v0.8-S0: surfaced top-level so clients/tests don't dig into config
      overlayId: OVERLAY_ID,
      launchMode: LAUNCH_MODE,
      dataRoot: paths.data, dataRootAliases: dataRootAliases(), homeDir: os.homedir(),   // homeDir:体验走查 #7,向导据此判「工作文件夹是不是整个用户目录」
      exePath: exePath(),
      // v1.0-S9 exe 改名 Ruyi.exe;双名兼容探测——先探新名,再探旧名(兼容窗口:存量安装/旧 launcher,建议 v2.0 收口)。
      exePresent: fs.existsSync(path.join(externalRoot(), 'Ruyi.exe')) || fs.existsSync(path.join(externalRoot(), 'WinClaudeWorkbench.exe')),
      isPkg: isPkg(),
      config: maskProviders(config), // F2: never emit plaintext provider api keys in the response
      semanticRuntime: semanticRuntimeStatusNow(config),   // 150 U10：设置页语义开关那一行的模型状态(只读视图,见 semanticRuntimeStatusView)
      permissionModes: PERMISSION_MODES,
      ...conversationStatus,
      providerPresets: PROVIDER_PRESETS, // v0.5: built-in OpenAI-compatible provider templates (local Ollama/LM Studio + custom; no vendor presets)
      toolbox: typeof ToolboxHooks.statusView === 'function' ? ToolboxHooks.statusView(config) : { autoDiscover: false, components: [] },   // ruyi-toolbox 已登记的组件与各自状态(只读视图;命令不出进程)
      claudeEndpointPresets: CLAUDE_ENDPOINT_PRESETS, // v1.4.4: third-party Anthropic-compatible endpoint templates for the Claude CLI engine (custom only; no vendor presets)
      detectedClaudePath: detectClaudePath(),
      detectedKimiPath: detectKimiPath(),
      ...(agentCliSearching ? { agentCliSearching } : {}),   // neither found nor missing yet: the page says so and asks again
      agentCliDrivers: Object.values(AGENT_CLI_TYPES).map(d => ({ ...d, path: selectedAgentCli({ ...config, agentCliType: d.id }).detected })),
      mcpConfigPath: mcpConfigFilePath(),
      // v0.7d: desktop MCP discovery status for the settings UI. `detected` is the autodetect result
      // (null when not found); `resolved` is what would actually be launched (honors explicit overrides).
      desktopMcp: desktopPending ? {
        enabled: !!(config.desktopMcp && config.desktopMcp.enabled), detected: null, resolved: null, probing: true,
      } : await (async () => {
        // 39 号文:先等那趟异步预热。缓存热时它是个已决 Promise(零开销);冷时若不等,下面两行会
        // 同步 spawnSync 逐个探候选,把整个进程钉住 ~2 s —— e2e 每件的首个 /api/status 正是这一处。
        await ensureDesktopMcpWarm(config);
        const enabled = !!(config.desktopMcp && config.desktopMcp.enabled);
        const detected = detectDesktopMcp();
        const resolved = resolveExternalMcpServers(config).find(s => s.id === 'ai-computer-control') || null;
        return {
          enabled,
          detected: detected ? { command: detected.command, args: detected.args, via: detected.via, pythonSource: detected.pythonSource || '' } : null,
          resolved: resolved ? { command: resolved.command, args: resolved.args, cwd: resolved.cwd || '', pythonSource: resolved.pythonSource || '' } : null,
        };
      })(),
      health,
      manifest,
      // 118c: 一次性启动提示(上次启动失败的人话 / 本次改用了哪个端口)。纯进程内常量,恒定形状,
      // 两个位都可能为 null。前端顶部条消费,详见 START_NOTICE 处的口径说明。
      startNotice: START_NOTICE,
      // v0.8-S1: vendored-binary capability probe (additive). S6's capability matrix will formally own
      // this; the `rg` field is established here so file_search's fast-path status is observable now.
      // 145-W3:异步探测＋进程级缓存(修前 hasRg() 冷缓存在请求路径上 spawnSync rg --version);rgSource 加法字段。
      binaries: await probeRgAsync().then(info => ({ rg: !!info, rgSource: info ? info.source : null })).catch(() => ({ rg: false, rgSource: null })),
      // v0.9-S1 (C6): expose the ERROR_CLASSES table top-level so the error-humanization UI renders zh/next
      // from the single server-side source of truth (result.errorClass keys into this) — no double-maintain.
      errorClasses: ERROR_CLASSES,
      // 116c: /api/status 的工具清单是【设置页面向用户的目录】,管家工具族一律不出现在这里(四个
      // offer 面之一)—— 它们只属于 kind==='steward' 的管家会话,不是用户可挑选的会话工具。
      tools: MCP_TOOLS.filter(t => (t.name !== 'observation_recall' || observationRecallEnabled(config)) && !isStewardToolName(t.name)).map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    }));
  }
  // v0.8-S6: capability matrix (§7.2). Read-only → same-origin gate is enough (not in needsToken). 60s
  // internal cache; ?force=1 busts it (used by the UI popover for an on-open refresh). Never throws.
  if (req.method === 'GET' && pathname === '/api/capabilities') {
    const config = await readConfig();
    const force = new URL(req.url, 'http://x').searchParams.get('force') === '1';
    const caps = await getCapabilities(config, force).catch(() => null);
    if (!caps) return send(res, json({ ok: false, error: 'capability probe failed' }, 500));
    return send(res, json({ ok: true, ...caps }));
  }
  // ── v0.9-S2 Playbooks (§7.8 / §4 C2) ──────────────────────────────────────────────────────────────
  // GET: 内置 ∪ 用户 playbook,每项经能力矩阵评 available + unavailableReason(read-only, same-origin only).
  // 3.1:首页任务卡开机就要出来 —— 不等冷能力探测;矩阵还会变时带 capabilitiesPending:true,前端隔一会儿再取(06 listPlaybooksNonBlocking)。
  // 也不等开机首批 CLI 路径探测(01 150 S17,实测 0.8–4.7 s):清单与能力矩阵都用不到 claudePath / kimiPath,其余字段与正常读逐字节相同。
  if (req.method === 'GET' && pathname === '/api/playbooks') {
    const config = await readConfig({ cliPaths: 'provisional' });
    const { playbooks, capabilitiesPending } = await listPlaybooksNonBlocking(config);
    return send(res, json({ ok: true, playbooks, capabilitiesPending }));
  }
  // 127-A-S02(41 号文 §5.9):自然语言 → 服务入口匹配。read-only 计算(评既有清单,零持久化),
  // 鉴权在 ROUTE_AUTH 按 token-browser 档(与 GET 同);匹配逻辑与引导上限全在 06 的 matchServiceEntry。
  if (req.method === 'POST' && pathname === '/api/playbooks/service-match') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    const playbooks = await listPlaybooksWithAvailability(config);
    return send(res, json({ ok: true, match: matchServiceEntry(body && body.query, playbooks) }));
  }
  // POST /api/playbooks/draft {sessionId} — 让当前引擎从会话起草一个 playbook 草稿(token-gated above).
  // Must come BEFORE the generic POST /api/playbooks handler so the /draft suffix isn't swallowed.
  if (req.method === 'POST' && pathname === '/api/playbooks/draft') {
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    return send(res, json(body.mode === 'sources' ? await playbookReuseSources(sessionId) : await draftPlaybookFromSession(sessionId, { selection: body.selection })));
  }
  // POST /api/playbooks — save a user playbook (normalized; token-gated). Body = the playbook object.
  if (req.method === 'POST' && pathname === '/api/playbooks') {
    const body = await readJsonBody(req);
    const pb = normalizePlaybook(body && body.playbook ? body.playbook : body);
    if (!pb) return send(res, json({ ok: false, error: '无效的 playbook(缺 id/title/promptTemplate)' }, 400));
    const saved = await saveUserPlaybook(pb);
    return send(res, json({ ok: true, playbook: saved }));
  }
  // DELETE user playbook via POST /api/playbooks/<id> + x-http-method:DELETE (sessions convention).
  // Built-in ids (no user override file) → 403. A user override CAN be deleted (reverts to built-in).
  if (pathname.startsWith('/api/playbooks/') && (req.method === 'DELETE' || (req.method === 'POST' && req.headers['x-http-method'] === 'DELETE'))) {
    const id = path.basename(pathname); // guards traversal
    const r = await deleteUserPlaybook(id);
    if (r.ok) return send(res, json(r));
    return send(res, json(r, r.builtin ? 403 : 404));
  }
  // ── v0.9-S3 (C3) Workspace-by-fingerprint + native folder picker ────────────────────────────────────
  // POST /api/workspace/resolve {name, children[]} — locate the dropped folder's real absolute path by
  // fingerprint (basename + first-level child names). Token-gated (whitelisted above). Never throws.
  if (req.method === 'POST' && pathname === '/api/workspace/resolve') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    try {
      const r = await resolveWorkspace({ name: body && body.name, children: body && body.children }, config);
      return send(res, json(r));
    } catch (e) {
      return send(res, json({ ok: false, error: String(e && e.message || e), matches: [] }));
    }
  }
  // POST /api/pick-folder {title?, initialDir?} — pop the native Windows folder picker (STA). Token-gated. 120s.
  // initialDir:对话框从哪个文件夹打开(通常是当前工作文件夹);只认本机盘符绝对路径,其余忽略(见 DesktopShell.folderPickerEnv)。
  if (req.method === 'POST' && pathname === '/api/pick-folder') {
    const body = await readJsonBody(req);
    return send(res, json(await DesktopShell.pickFolder({ title: body && body.title, initialDir: body && body.initialDir })));
  }
  // 体验走查 #7: POST /api/workspace/dedicated —— 默认工作文件夹是整个用户目录(读/写/执行全开)时,向导给一枚
  // 「用一个专用文件夹」:建(已有就复用)「文档\如意工作区」(没有「文档」就放在用户目录下)并回它的路径。
  // 只建这一个固定名字的目录,不收任何路径参数;设成默认工作区仍走前端既有的 setWorkspace(带护栏)。
  if (req.method === 'POST' && pathname === '/api/workspace/dedicated') {
    const docs = path.join(os.homedir(), 'Documents');
    const dir = path.join(fs.existsSync(docs) ? docs : os.homedir(), '如意工作区');
    try { await fsp.mkdir(dir, { recursive: true }); } catch (e) { return send(res, json({ ok: false, error: String(e && e.message || e) }, 500)); }
    return send(res, json({ ok: true, path: dir }));
  }
  // 第53波 EC-B(53d): POST /api/pick-file - 原生文件选择器(OpenFileDialog,选 overlay zip 等)。token 级。
  if (req.method === 'POST' && pathname === '/api/pick-file') {
    const body = await readJsonBody(req);
    return send(res, json(await DesktopShell.pickFile(body && body.filter)));
  }
  if (req.method === 'GET' && pathname === '/api/models') {
    // Live-enriched model list. For an active native provider: its models ∪ live GET /models.
    // Otherwise the Claude path: proxy ∪ offline. Read-only, best-effort; never throws.
    // 124（用户 2026-09-14 走查①「刷新模型列表失效了，无论 kimi code 还是 Provider」）：这份列表要按
    // 【正在看的这条会话】的引擎路由派生，与上面 GET /api/status 同一个判据（configForSessionEngineRoute：
    // 会话级 engineRoute 优先，agent 路由会把 activeProvider 清空）。修前这里只读全局 config —— 线程头把
    // 这条线程切到 Kimi Code 或另一个 provider 之后，全局 activeProvider 仍是老那一个，于是刷新的是
    // 【全局那条路由】的模型：前端把它们折回 providers[全局] / status.models，而 chip 菜单读的是
    // 【这条会话这条路由】的那一份（steward-chips.js 的 modelOptions）—— 按下 ↻、toast 也说
    // 「模型已刷新（代理 N 个）」，屏幕上的列表一个字没变。真机实测（本机 8765）：
    //   GET /api/status?sessionId=<kimi 路由的会话> → models = kimi 那两条
    //   GET /api/models（无会话）                  → engine=openai provider=deepseek 的 4 条
    // 两个端点各说一套，正是这条不对齐。
    const config = await readConfig();
    let modelsConfig = config;
    try {
      const requestedSessionId = safeSessionId(new URL(req.url, 'http://127.0.0.1').searchParams.get('sessionId') || '');
      if (requestedSessionId) {
        const modelsHead = await readSessionRouteHead(requestedSessionId);   // 同 /api/status:只读头,零副作用
        if (modelsHead) modelsConfig = configForSessionEngineRoute(config, modelsHead);
      }
    } catch { /* 无效或读不到的 sessionId：与 status 同样退回全局新任务默认值 */ }
    const provider = activeOpenAiProvider(modelsConfig);
    if (provider) {
      const live = await fetchOpenAiModels(provider).catch(() => ({ models: [] }));
      const seen = new Map();
      // v1.0.2-S2: 每个模型对象带 contextLength(有则带)。探测(live)条目自带; 无探测时回退探测缓存;
      // 再无探测则使用版本化名称表，让离线 Provider 模型列表也能显示当前默认值；
      // 已有条目在 live 补到 contextLength 时就地补齐(only-add, 不改既有字段语义)。
      // 用户在模型菜单里删过的那一行（providers[].hiddenModels）在这【一个】合并点挡掉：saved 清单与
      // live 发现两条来源都过同一个 add，所以 ↻ 刷新不会把刚删掉的模型还回来。
      const hidden = new Set((Array.isArray(provider.hiddenModels) ? provider.hiddenModels : [])
        .map(v => String(v || '').trim()).filter(Boolean));
      // 2026-09-20（用户实报「保存了语音模型后，再点保存会消失」的真根因）：修前这里只留 id／label／contextLength，
      // models[].caps（['asr'] 这类能力标记）在合并时被丢掉；前端又把这份清单折回 state.config.providers[].models
      // （provider-settings.js 的刷新折回），于是内存里的配置从此没有语音标记 —— 选择器回落「无候选」，
      // 而下一次整份保存（草稿由这份内存配置播种）把盘上的标记也一起抹掉。配置里那一条带的 caps 原样带出去。
      const add = (id, label, contextLength, caps) => {
        const k = String(id || ''); if (!k || hidden.has(k)) return;
        const cl = (Number.isFinite(contextLength) && contextLength > 0) ? Math.round(contextLength)
          : (cachedContextLength(provider, k) || contextWindowFromTable(k, provider));   // 本机端点:表原值,不抬 1M
        if (!seen.has(k)) { const o = { id: k, label: label || k }; if (cl) o.contextLength = cl; if (Array.isArray(caps) && caps.length) o.caps = caps.slice(); seen.set(k, o); }
        else if (cl && !seen.get(k).contextLength) seen.get(k).contextLength = cl;
      };
      for (const m of (provider.models || [])) add(m.id, m.label, m.contextLength, m.caps);
      for (const m of (live.models || [])) add(m.id, m.label, m.contextLength);
      return send(res, json({ ok: true, engine: 'openai', provider: provider.id, models: [...seen.values()], proxyCount: (live.models || []).length }));
    }
    // Agent CLI 路由:整份应答由该 CLI 的适配器给(05 modelCatalog.discover;Kimi 问 CLI 自己,Claude 走 Anthropic 口径)。
    return send(res, json(await agentCliAdapter(modelsConfig.agentCliType).modelCatalog.discover(modelsConfig)));
  }
  if (req.method === 'POST' && pathname === '/api/config') {
    const body = await readJsonBody(req);
    // Settings-only request metadata is not a persisted configuration field.
    const hasFirstProviderIntent = body && typeof body === 'object' && Object.hasOwn(body, 'selectFirstChatProvider');
    if (hasFirstProviderIntent && (typeof body.selectFirstChatProvider !== 'boolean' || body.selectFirstChatProvider && !Array.isArray(body.providers))) {
      return send(res, apiFailure('config.first_provider_intent_invalid', {}, 'selectFirstChatProvider must be a boolean accompanying providers', 400));
    }
    const selectFirstChatProvider = hasFirstProviderIntent && body.selectFirstChatProvider === true;
    if (hasFirstProviderIntent) delete body.selectFirstChatProvider;
    let next = null;
    try {
      next = await ConfigPatchHooks.applyConfigPatch(body, { selectFirstChatProvider }); // 06k 填入(见 01 的 ConfigPatchHooks 头注)
    } catch (error) {
      // 116-3 B1:切全局默认权限到「全自动」缺 confirm:true -> 409,错误码与 13d 的线程级 PATCH 同一个。
      if (error && error.code === 'permission.confirm_required') {
        return send(res, apiFailure('permission.confirm_required', { permissionMode: String(error.permissionMode || '') },
          String(error.message || ''), 409));
      }
      // 107-S2:掩码回传 + 启动向量变了 -> 409 整份拒绝(零写入)。params 里只带条目名与字段名,绝不带值;
      // 前端按【码】分支(不按中文),见 provider-settings.js 的 saveConfigPartial。
      if (error && error.code === 'config.masked_secret_vector_changed') {
        return send(res, apiFailure('config.masked_secret_vector_changed',
          { conflicts: Array.isArray(error.conflicts) ? error.conflicts : [] }, String(error.message || ''), 409));
      }
      throw error;
    }
    // 设置页停用／启用了某个 toolbox 组件(或动了总开关)→ 对账一次:该停的停、该起的起、自动生成的服务商条目跟上。
    // 只在这次补丁确实带了 toolbox 键时才做 —— 平常的保存不该顺手去探一圈端口。不 await:保存的回包不等进程起来。
    if (body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'toolbox') && typeof ToolboxHooks.reconcile === 'function') void ToolboxHooks.reconcile().catch(() => {});
    return send(res, json({ ok: true, config: maskProviders(next) })); // F2: masked response
  }
  if (req.method === 'GET' && pathname === '/api/agent-roles') {
    const config = await readConfig();
    const u = new URL(req.url, 'http://x');
    const cwd = normalizeCwd(u.searchParams.get('cwd') || config.defaultWorkspace, config.defaultWorkspace);
    const roles = await getAgentRoleLibrary(cwd, config);
    const builtinRoles = BUILTIN_AGENT_ROLES.map(r => normalizeAgentRole(r, { source: 'builtin', builtin: true }));
    const globalRoles = (config.agentRoleOverrides || []).map(r => normalizeAgentRole(r, { source: 'global' })).filter(Boolean);
    // 角色编辑器会整份存回:读不了就报错;写坏了就说明白(projectRolesError),页面不许把空名单存回去,全局角色照常能改。只拿来挑选的页面照旧。
    let projectRolesError = null;
    const projectRoles = await readProjectAgentRoles(cwd, { forEdit: /[?&]edit=1\b/.test(req.url) }).catch(error => { if (error.code !== 'storage.file_damaged') throw error; projectRolesError = { code: error.code, params: error.apiParams, message: error.message }; return []; });
    const nativeClaudeRoles = await readClaudeProjectAgentRoles(cwd);
    const claudeDefs = await buildClaudeAgentDefinitions(cwd, config);
    const mcpServers = [{ id: RUYI_MCP_SERVER_ID, label: 'Ruyi Workbench' }, ...resolveExternalMcpServers(config).map(s => ({ id: s.id, label: s.label || s.id }))];
    // 安全走查 S3:项目来源的角色带上【有效档位】标注(effectivePermissionMode / effectiveToolTier / roleClamped),按全局默认档夹;
    // 角色自己声明的 permissionMode / toolTier 原样不动(设置页编辑器按它存回)。真正起跑时按那条线程的实际档再夹一次。
    const parentModeForRoles = config.permissionMode;
    const projectRolesView = projectRoles.map(r => annotateAgentRoleEffective(r, parentModeForRoles));
    const nativeClaudeRolesView = nativeClaudeRoles.map(r => annotateAgentRoleEffective(r, parentModeForRoles));
    return send(res, json({ ok: true, cwd, roles, builtinRoles, globalRoles, projectRoles: projectRolesView, ...(projectRolesError ? { projectRolesError } : {}), nativeClaudeRoles: nativeClaudeRolesView, mcpServers, drivers: { openai: { mode: 'workbench-native' }, claude: { mode: 'claude-native', flag: '--agents', synced: Object.keys(claudeDefs.definitions), omitted: claudeDefs.omitted } } }));
  }
  if (req.method === 'POST' && pathname === '/api/agent-roles') {
    const body = await readJsonBody(req);
    const scope = body && body.scope === 'project' ? 'project' : 'global';
    const roles = (Array.isArray(body && body.roles) ? body.roles : []).map(r => normalizeAgentRole(r, { source: scope })).filter(Boolean).slice(0, 32);
    if (scope === 'project') {
      const cwdRaw = String(body && body.cwd || '');
      if (!cwdRaw || !path.isAbsolute(cwdRaw)) return send(res, json({ ok: false, error: 'project scope requires an absolute cwd' }, 400));
      const cwdBad = await projectCwdDirectoryFailure(cwdRaw);   // 不存在/是文件:400 人话,不再 500 + ENOTDIR 原文
      if (cwdBad) return send(res, cwdBad);
      const saved = await saveProjectAgentRoles(path.resolve(cwdRaw), roles);
      return send(res, json({ ok: true, scope, roles: saved, file: projectAgentRoleFile(cwdRaw) }));
    }
    // 117n-M2:走 mutateConfig 的临界区(此前裸 readConfig -> 改字段 -> writeConfig:与并发的
    // /api/config 保存互吞 —— 存角色的那一下能把刚存的 Provider 整份回滚成读时的旧值)。
    const saved = await mutateConfig(async (config) => { config.agentRoleOverrides = roles; });
    return send(res, json({ ok: true, scope, roles: saved.config.agentRoleOverrides }));
  }
  if (req.method === 'GET' && pathname === '/api/agent-workflows') {
    const config = await readConfig(); const u = new URL(req.url, 'http://x');
    const cwd = normalizeCwd(u.searchParams.get('cwd') || config.defaultWorkspace, config.defaultWorkspace);
    const layers = await getAgentWorkflowLayers(cwd);
    return send(res, json({ ok: true, cwd, workflows: layers.workflows, saved: layers.saved }));
  }
  if (req.method === 'POST' && pathname === '/api/agent-workflows') {
    const body = await readJsonBody(req); const scope = body && body.scope === 'project' ? 'project' : 'personal';
    const config = await readConfig(); const cwd = normalizeCwd(body && body.cwd || config.defaultWorkspace, config.defaultWorkspace);
    if (scope === 'project') { const cwdBad = await projectCwdDirectoryFailure(cwd); if (cwdBad) return send(res, cwdBad); }   // 同 /api/agent-roles(先于工作流本体校验:目录都不对就没必要往下)
    const draft = normalizeAgentWorkflow(body && body.workflow, { source: scope });
    if (!draft && Array.isArray(body?.workflow?.nodes)) {
      const submitted = body.workflow.nodes;
      if (submitted.length > AGENT_LIMITS.nodes) return send(res, apiFailure('agent_workflow.too_many_nodes', { max: AGENT_LIMITS.nodes }, '工作流最多支持 ' + AGENT_LIMITS.nodes + ' 个节点，请拆分后再保存。', 400));
      const index = submitted.findIndex(n => [n?.task, n?.context].some(value => String(value || '').trim().length > AGENT_INSTRUCTION_MAX));
      if (index >= 0) return send(res, apiFailure('agent_workflow.text_too_long', { node: index + 1, max: AGENT_INSTRUCTION_MAX }, '第 ' + (index + 1) + ' 个节点的任务或背景超过 ' + AGENT_INSTRUCTION_MAX + ' 字符，请拆分或改用文件。', 400));
    }
    const problem = draft ? agentWorkflowSaveProblem(draft, new Set((await getAgentRoleLibrary(cwd, config)).map(r => r.id))) : null;
    if (problem) return send(res, apiFailure(problem.code, problem.params, `无效工作流：${problem.message}`, 400));
    const workflow = await saveAgentWorkflow(scope, cwd, body && body.workflow);
    if (!workflow) return send(res, json({ ok: false, error: '无效工作流：需要唯一 id 和标题；节点 id 不重复、任务非空，依赖只能指向其它已有节点' }, 400));
    return send(res, json({ ok: true, scope, workflow }));
  }
  if (pathname.startsWith('/api/agent-workflows/') && (req.method === 'DELETE' || (req.method === 'POST' && req.headers['x-http-method'] === 'DELETE'))) {
    const id = String(pathname.slice('/api/agent-workflows/'.length)).toLowerCase(); const body = req.method === 'POST' ? await readJsonBody(req) : {};
    const config = await readConfig(); const scope = body && body.scope === 'project' ? 'project' : 'personal'; const cwd = normalizeCwd(body && body.cwd || config.defaultWorkspace, config.defaultWorkspace);
    if (scope === 'project') { const cwdBad = await projectCwdDirectoryFailure(cwd); if (cwdBad) return send(res, cwdBad); }
    return send(res, json({ ok: await deleteAgentWorkflow(scope, cwd, id), id, scope }));
  }
  if (req.method === 'POST' && pathname === '/api/provider/test') {
    // Test a provider's base URL + key by listing its models. Body: { provider } (saved or draft) or a bare provider.
    const body = await readJsonBody(req);
    let rawProvider = (body && body.provider) || body;
    // F2 (安全): the UI may send back a masked apiKey (`••••…`) from GET /api/status — restore the real
    // key from the same-id provider in config before firing the test, else the test would use the mask.
    if (rawProvider && typeof rawProvider === 'object') {
      const cfg = await readConfig();
      // 107-S2(M5):这条路会拿还原后的 key 真的往 baseUrl 发一次请求 —— 「改了地址 + 回传掩码」在这里
      // 不是「写错一份配置」而是【当场把真密钥送出去】。所以先过同一道闸,命中就【不发请求】直接回错,
      // 错误形状沿用本路由既有的 {ok:false,error,errorClass} (前端 errorMessageOf/ERROR_CLASSES 已认它),
      // 另带一个稳定 code 供按码分支。
      const conflicts = maskedSecretConflicts({ providers: [rawProvider] }, cfg);
      if (conflicts.length) {
        return send(res, json({
          ok: false, code: 'config.masked_secret_vector_changed', errorClass: 'provider_misconfigured',
          error: maskedSecretConflictMessage(conflicts), models: [],
        }));
      }
      rawProvider = unmaskProviders([rawProvider], cfg.providers)[0];
    }
    const sp = sanitizeProvider(rawProvider);
    if (!sp) return send(res, json({ ok: false, error: 'invalid provider (need at least an id + baseUrl)' }));
    // 先列模型清单(顺带回填下拉),再用填好的模型按选定的协议发一次最小补全。修前有清单就算通:清单不分协议、有的网关还不查密钥,
    // 协议选错时测试说成功、之后每个回合都 404。没有清单的端点(多数 Anthropic 兼容网关)必须填了模型才测得了。
    let probe = await fetchOpenAiModels(sp, 6000);
    const modelsMissing = (!probe.ok && (probe.notAList === true || /\bHTTP (?:404|405|501)\b/.test(String(probe.error || '')))) || (probe.ok && !(probe.models || []).length);
    const apiStyle = normalizeProviderApiStyle(sp.apiStyle);
    const model = String(sp.model || (modelsMissing && sp.models && sp.models[0] && sp.models[0].id) || '').trim();
    if (modelsMissing && !model) {
      return send(res, json({ ok: false, code: 'provider.test_needs_model', errorClass: 'provider_misconfigured', apiStyle, models: [],
        error: '这个端点不提供模型清单:请先填写模型名再测试' }));
    }
    // 只做语音识别的模型没有对话接口,拿它发补全必然 404:清单拿到了就是通了;清单也拿不到时按清单那一次的报错说。
    const caps = (sp.models || []).find(m => m && m.id === model)?.caps;
    const speech = Array.isArray(caps) && caps.length > 0 && caps.every(cap => cap === 'asr' || cap === 'asr-stream');
    if (speech && probe.ok) return send(res, json({ ok: true, models: probe.models || [], model, apiStyle }));
    if (!speech && (modelsMissing || (probe.ok && model))) {
      const listed = modelsMissing ? { models: [], modelsUnavailable: true } : { models: probe.models };
      const reach = await probeProviderCompletion(sp, model, 15000);
      if (reach.ok) return send(res, json({ ok: true, ...listed, probe: 'completion', model, apiStyle }));
      // 清单拿到了、只是模型 15 秒内没答完:多半是本机模型还在装载。地址与密钥没有问题,不报失败,界面补一句。
      if (!modelsMissing && reach.error === 'timeout') return send(res, json({ ok: true, ...listed, probe: 'completion', model, apiStyle, modelSlow: true }));
      // 404 / 405:这个地址多半说的是另一种协议。另外两种各试一次,有应答的就点名。
      const others = /\bHTTP 40[45]\b/.test(String(reach.error || '')) ? Object.keys(PROVIDER_WIRE_PROTOCOLS).filter(style => style !== apiStyle) : [];
      const answers = await Promise.all(others.map(style => probeProviderCompletion({ ...sp, apiStyle: style }, model, 8000)));
      const workingApiStyle = others.find((style, i) => answers[i].ok);
      if (workingApiStyle) {
        return send(res, json({ ok: false, code: 'provider.test_wrong_protocol', errorClass: 'provider_misconfigured', apiStyle, workingApiStyle, model, models: listed.models,
          error: '协议选错了:这个地址用的是 ' + workingApiStyle + ' 协议' }));
      }
      probe = { ok: false, error: reach.error, models: listed.models, probe: 'completion', model };
    }
    // 审计 P2: 测试连接把裸 'HTTP 401' 直接回吐给用户 —— 首跑最高频故障(密钥错/无权限)却无人话、无下一步。常见状态映射成
    // 稳定 code(前端按 code 取本地化文案,并按协议给 Base URL 的写法提示)+ errorClass;error 仍是中文兜底句,detail 是原始报文。
    if (!probe.ok && probe.error) {
      const e = String(probe.error);
      // 先按字面抹掉本次请求带出去的 key / 自定义头的值(服务商常把它们回显在报文里,模式表认不全),再过模式表。
      const detail = redact(providerScrubSecrets(e, sp)).slice(0, 300);
      if (providerOutOfCredit(e)) Object.assign(probe, { code: 'provider.test_no_credit', errorClass: 'provider_no_credit', error: '账户余额不足或额度用尽(' + detail + '):请充值或提高额度' });
      else if (/\bHTTP 40[13]\b|unauthorized|authentication/i.test(e)) Object.assign(probe, { code: 'provider.test_unauthorized', errorClass: 'provider_misconfigured', error: '密钥无效或无权限(' + detail + '):请检查 API Key 是否正确、是否有额度/权限' });
      // 补全试探的 404 若正文点名了模型(Anthropic 官方 / OpenAI / vLLM 对未知模型都回 404)是「模型名」的问题,不是地址;
      // 裸 404(地址 / 路径错)正文里没有独立的 model 一词。model 后面接 _ 的(model_not_found)照算,models / remodel 不算。
      else if (probe.probe === 'completion' && /\bHTTP 404\b/.test(e) && /(?<![a-z])model(?![a-z])/i.test(e)) Object.assign(probe, { code: 'provider.test_model_rejected', errorClass: 'provider_misconfigured', error: '模型名可能不对(' + detail + ')' });
      else if (/\bHTTP 404\b/i.test(e)) Object.assign(probe, { code: 'provider.test_not_found', errorClass: 'provider_misconfigured', error: '端点地址可能不对(' + detail + '):检查 Base URL' });
      else if (probe.probe === 'completion' && /\bHTTP 4\d\d\b/.test(e) && /model/i.test(e)) Object.assign(probe, { code: 'provider.test_model_rejected', errorClass: 'provider_misconfigured', error: '模型名可能不对(' + detail + ')' });
      else if (/timeout|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/i.test(e)) Object.assign(probe, { code: 'provider.test_unreachable', errorClass: 'network_down', error: '连不上端点(' + detail + '):检查网络与 Base URL,内网端点确认可达' });
      else Object.assign(probe, { code: 'provider.test_failed', error: detail });
      probe.detail = detail;
      probe.apiStyle = apiStyle;
    }
    return send(res, json(probe));
  }
  // EC-D Wave 65: session CRUD routes live in 13d-core-domain-routes.js.
  await handleSessionApiRoutes(req, res, pathname); if (res.writableEnded) return;
  // 第70波(EC-E):/api/missions 聚合只读投影,同在 13d。
  await handleMissionsApiRoutes(req, res, pathname); if (res.writableEnded) return;
  // v1 技能体系: 统一技能注册表(四源合并)。read-only → same-origin gate 足够(不在 needsToken)。?cwd= 供
  // 解析项目级技能(<cwd>/.ruyi/skills);缺省用 defaultWorkspace。向后兼容: 保留 skills 数组字段名,每项在
  // 原有 name/description/insert 之外新增 kind/source/dir/available/unavailableReason,并给老前端 type=kind。
  if (req.method === 'GET' && pathname === '/api/skills') {
    const config = await readConfig();
    const cwdQ = new URL(req.url, 'http://x').searchParams.get('cwd') || '';
    // P3-2: ?cwd= 决定项目级技能(<cwd>/.ruyi/skills)的解析根 —— 约束它必须落在本应用允许触碰的工作区根内
    // (fileAllowedRoots: defaultWorkspace + recentWorkspaces + dataRoot),否则忽略该参数、静默回退 defaultWorkspace
    // (不报错),防调用方传入任意路径去解析该目录外仓库里的项目技能。
    let cwd = normalizeCwd(config.defaultWorkspace, config.defaultWorkspace);
    if (cwdQ) {
      const resolved = normalizeCwd(cwdQ, config.defaultWorkspace);
      if (pathWithinAnyRoot(path.resolve(resolved), fileAllowedRoots(null, config))) cwd = resolved;
    }
    const registry = await loadSkillRegistry(cwd, config).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
    const skills = registry.map(e => ({
      id: e.id, name: e.name, description: e.description, detail: e.detail || '', kind: e.kind, type: e.kind,
      source: e.source, insert: e.insert, dir: e.dir, requires: e.requires,
      available: e.available, unavailableReason: e.unavailableReason,
      // W8:从外部复制进如意的技能带「复制自」(技能库只读显示)。
      ...(e.copiedFrom ? { copiedFrom: e.copiedFrom, copiedFromPlugin: e.copiedFromPlugin || '' } : {}),
      ...(e.kind === 'command' ? { prompt: e.prompt || '' } : {}),
      // Playbook 条目带上完整 playbook 对象(前端「技能库」的 Playbook 项直接走 openPlaybookModal 流程)。
      ...(e.kind === 'playbook' && e.playbook ? { playbook: e.playbook } : {}),
      // 127-⑧:Playbook 条目的服务状态(四态,技能库行说「未知」靠它);技能/命令条目形状不变。
      ...(e.kind === 'playbook' ? { status: e.status } : {}),
    }));
    return send(res, json({ ok: true, skills }));
  }
  // v1 技能体系: 设置本会话启用的技能。body {sessionId, skills:[ids 或 {id}]}。校验 id 存在于注册表且 kind==='skill'、
  // 去重、截 8,每项落盘为 {id, source}(P2-2 来源锁定),写 session 后回 {ok, skills}。浏览器调用受 uiMutatingRoute
  // token 门(P3-7,与 /api/sessions 同级);非浏览器 loopback(e2e)仍只走 same-origin。
  if (req.method === 'POST' && pathname === '/api/session/skills') {
    const body = await readJsonBody(req);
    const result = await setSessionSkillsCore(String(body && body.sessionId || ''), body && body.skills);
    if (!result.ok && result.status === 409) return send(res, apiFailure(result.error, {}, '这条会话在写入期间被撤回过,这次改动没有落盘,请重试', 409));
    if (!result.ok) return send(res, json({ ok: false, error: result.error }, 404));
    return send(res, json({ ok: true, skills: result.skills }));
  }
  // v2.5: 删除用户技能。DELETE /api/skills {id, confirm}。「不要太简单」的摩擦:confirm 必须等于 id
  // (前端弹确认窗要求输入 id 才解锁确认键)。仅 source==='user' 可删(对应 paths.skills/<id>/ 目录);
  // builtin/project/claude-code 拒绝并给原因(builtin 是内置、project 在用户项目里、claude-code 是 Claude Code
  // 的文件 -- 都不该由 Ruyi 删)。路径双保险:entry.dir 必须解析为 paths.skills/id,防穿越/调包。
  if (req.method === 'DELETE' && pathname === '/api/skills') {
    const body = await readJsonBody(req);
    const id = String((body && body.id) || '').trim();
    const confirm = String((body && body.confirm) || '').trim();
    if (!id || !SKILL_ID_RE.test(id)) return send(res, json({ ok: false, error: '无效的技能 id' }, 400));
    if (confirm !== id) return send(res, json({ ok: false, error: '确认不匹配:请输入该技能的 id 以确认删除' }, 400));
    const config = await readConfig();
    const registry = await loadSkillRegistry('', config).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
    const entry = registry.find(e => e && e.id === id && e.kind === 'skill');
    if (!entry) return send(res, apiFailure('skill.not_found', { id }, '未找到该技能: ' + id, 404));
    if (entry.source !== 'user') return send(res, apiFailure('skill.not_yours', { id, source: entry.source || '' }, `仅可删除用户技能(当前来源: ${entry.source || '未知'})。内置/项目/Claude Code 技能请到对应位置管理。`, 403));
    const expected = path.resolve(paths.skills, id);
    const actual = path.resolve(entry.dir || '');
    if (actual !== expected) return send(res, json({ ok: false, error: '路径校验失败:技能目录不在用户技能目录下' }, 400));
    try { await fsp.rm(actual, { recursive: true, force: true }); }
    catch (e) { return send(res, json({ ok: false, error: '删除失败: ' + ((e && e.message) || String(e)) })); }
    logEvent({ kind: 'skill_delete', id });
    return send(res, json({ ok: true, id, removed: true }));
  }
  // ── v2 跨会话记忆(团队模式 v2 Phase 3, 设计稿 C) ─────────────────────────────────────────────
  // POST /api/session/memories:memories=固定选择；useDefault=true 恢复项目+全局默认检索，并可携带会话排除项。
  if (req.method === 'POST' && pathname === '/api/session/memories') {
    const body = await readJsonBody(req);
    const session = await loadSession(String(body && body.sessionId || '')).catch(() => null);
    if (!session) return send(res, apiSessionNotFound());
    const config = await readConfig();
    const cwd = normalizeCwd(session.cwd, config.defaultWorkspace);
    const registry = await loadMemoryRegistry(cwd).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
    const byKey = new Map(registry.map(e => [e.scope + ':' + e.id, e]));
    const projKey = projectKeyForCwd(cwd); // P3-3: 权威 projectKey(取自 session.cwd),给 project 条目落盘锁定来源
    // 128b:三个字段一起走 mutateSession 落盘(撤回插在中间时在新读的副本上重放,不被闸静默丢掉还回 ok)。
    const writeMemoryFields = async fields => {
      try {
        const written = await mutateSession(session.id, fresh => { Object.assign(fresh, fields); }, { writer: 'session_memories' });
        if (!written.session) { send(res, apiSessionNotFound()); return true; }
      } catch (error) {
        if (error && error.code === 'session.rewound_during_write') { send(res, apiFailure(error.code, {}, error.message, 409)); return true; }
        throw error;
      }
      { const reg = activeChildren.get(session.id); if (reg && reg.session) Object.assign(reg.session, fields); }
      return false;   // 没有替调用方回过话:调用方接着回成功
    };
    if (body && body.useDefault === true) {
      const excluded = [];
      const excludedSeen = new Set();
      for (const raw of (Array.isArray(body.memoryExclusions) ? body.memoryExclusions : [])) {
        const id = String((raw && raw.id) || '').trim();
        const scope = raw && raw.scope === 'global' ? 'global' : 'project';
        const key = scope + ':' + id;
        if (!byKey.has(key) || excludedSeen.has(key)) continue;
        excludedSeen.add(key);
        excluded.push(scope === 'project' ? { id, scope, projectKey: projKey } : { id, scope });
        if (excluded.length >= MEMORY_EXCLUSION_MAX) break;
      }
      if (await writeMemoryFields({ memories: [], memoriesExplicit: false, memoryExclusions: excluded })) return;
      return send(res, json({ ok: true, memories: [], memoriesExplicit: false, memoryExclusions: excluded }));
    }
    const cleaned = [];
    const seen = new Set();
    for (const raw of (Array.isArray(body && body.memories) ? body.memories : [])) {
      const id = String((raw && raw.id) || '').trim();
      const scope = (raw && raw.scope === 'global') ? 'global' : 'project';
      const key = scope + ':' + id;
      if (!byKey.has(key) || seen.has(key)) continue; // 只收注册表里存在的(存在性校验)
      seen.add(key);
      // P3-3: project 条目落盘 projectKey(锁定「启用当时的项目组」);global 无此概念。前端如传 projectKey 一律以服务端权威值覆盖。
      cleaned.push(scope === 'project' ? { id, scope, projectKey: projKey } : { id, scope });
      if (cleaned.length >= memoryFixedSelectionMax(config)) break;
    }
    // memoriesExplicit:true = 用户显式设置过 → 关闭默认自动启用
    if (await writeMemoryFields({ memories: cleaned, memoriesExplicit: true, memoryExclusions: [] })) return;
    return send(res, json({ ok: true, memories: cleaned, memoriesExplicit: true, memoryExclusions: [] }));
  }
  // GET /api/memory?cwd= —— 列表(global + 当前项目组 + 其它组供迁移)。返回记忆条目含绝对文件路径 → 属只读内容型
  // GET,须 tokenOk 自校验(v1.4.6-S1 DNS-rebinding 加固既定模式,同 /api/file/preview;GET 不过 mutating 鉴权块)。
  // ?cwd= 约束到 fileAllowedRoots,越界静默回退 defaultWorkspace(同 GET /api/skills 的 P3-2)。
  if (req.method === 'GET' && pathname === '/api/memory') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    const cwdQ = new URL(req.url, 'http://x').searchParams.get('cwd') || '';
    let cwd = normalizeCwd(config.defaultWorkspace, config.defaultWorkspace);
    if (cwdQ) { const resolved = normalizeCwd(cwdQ, config.defaultWorkspace); if (pathWithinAnyRoot(path.resolve(resolved), fileAllowedRoots(null, config))) cwd = resolved; }
    const registry = await loadMemoryRegistry(cwd).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
    const coreState = await resolveCoreMemoryState(cwd, registry, config).catch(() => ({ all: registry, active: [], standby: [], expired: [], stats: { total: registry.length, coreRequested: 0, active: 0, standby: 0, expired: 0, reviewDue: 0, charsUsed: 0, charLimit: coreMemoryCharBudget(config), itemLimit: coreMemoryMaxItems(config) } }));
    const projectKey = projectKeyForCwd(cwd);
    const otherProjects = await listMemoryProjectGroups(projectKey).catch(() => []);
    // limits:前端文案/上限读这里,不再各写一份死数(设置页可调:每回合相关记忆条数、会话固定选择上限)。
    const limits = { relevanceMax: memoryRelevanceMax(config), fixedSelectionMax: memoryFixedSelectionMax(config), coreItemMax: coreMemoryMaxItems(config), coreCharBudget: coreMemoryCharBudget(config) };
    return send(res, json({ ok: true, memories: coreState.all, core: coreState.stats, limits, projectKey, cwd, otherProjects }));
  }
  // GET /api/memory/item?id=&scope=&cwd= —— 读单条记忆全文(编辑回填)。返回文件正文 → 只读内容型 GET,须 tokenOk
  // 自校验(同 /api/memory 与 /api/file/preview 的 DNS-rebinding 加固模式)。
  if (req.method === 'GET' && pathname === '/api/memory/item') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    const sp = new URL(req.url, 'http://x').searchParams;
    const scope = sp.get('scope') === 'global' ? 'global' : 'project';
    const cwdQ = sp.get('cwd') || '';
    let cwd = normalizeCwd(config.defaultWorkspace, config.defaultWorkspace);
    if (cwdQ) { const resolved = normalizeCwd(cwdQ, config.defaultWorkspace); if (pathWithinAnyRoot(path.resolve(resolved), fileAllowedRoots(null, config))) cwd = resolved; }
    const item = await readMemoryItem(String(sp.get('id') || ''), scope, cwd);
    return send(res, json(item, item.ok ? 200 : 404));
  }
  // POST /api/memory/proposal {sessionId} —— 等用户确认的那张记忆候选卡,没有就是 proposal:null。只读:不起审稿、不写状态。
  // 审稿在回合收尾时由服务端起(10b),做完由 memory.proposal 推送;这里从不等它。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/proposal') {
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    return send(res, json(await replayPendingMemoryProposal(sessionId)));
  }
  // POST /api/memory/proposal/decision —— 只有用户在卡片上保存/忽略时落候选状态；仍不替用户写记忆。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/proposal/decision') {
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const r = await decideMemoryProposal(sessionId, String(body && body.proposalId || ''), String(body && body.decision || ''));
    return send(res, json(r, r.ok ? 200 : 404));
  }
  // POST /api/memory/proposal/apply —— 用户在维护卡片上确认后,按候选 kind 落盘(memory_revise 覆盖 /
  // relation_propose 写 confirmed 边 / relation_revoke 删边 / C3 memory_batch 按 accept[] 只存用户勾上的那几条)。
  // 模型只 propose,此路由只由 UI 调用(用户批准)。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/proposal/apply') {
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    if (!pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));
    const r = await applyMemoryRelationProposal(sessionId, String(body && body.proposalId || ''), cwd, { accept: body && body.accept, overrides: body && body.overrides });
    // 批量卡里有条目写盘失败(r.failed)是服务端故障,不是「候选不存在」:回 500,卡片留着让用户重试。
    // 带 errorCode 的失败(修订建议已过期等)走 apiFailure 稳定码,前端按码本地化。
    return send(res, memoryFailureResponse(r, r.ok ? 200 : (r.conflict ? 409 : (Array.isArray(r.failed) ? 500 : 404))));
  }
  // POST /api/memory/draft {sessionId} —— provider 起草(镜像 playbook/draft)。必须在通配 /api/memory/<id> 之前。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/draft') {   // 对抗轮 P3: 放行删除约定穿透
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    return send(res, json(await draftMemoryFromSession(sessionId)));
  }
  // POST /api/memory/migrate {id, fromKey, cwd} —— 迁移一条项目记忆到当前 cwd 的项目组。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/migrate') {   // 对抗轮 P3: 放行删除约定穿透
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    if (!pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));
    const r = await migrateMemory(String(body && body.id || ''), String(body && body.fromKey || ''), cwd);
    // P2-4: 同名冲突返回 409(Conflict),与一般失败 400 区分,供前端汇总「N 条冲突跳过」。
    return send(res, json(r, r.ok ? 200 : (r.conflict ? 409 : 400)));
  }
  // POST /api/memory/metadata —— 工具箱里的核心/重要性快捷操作。先读原条目再完整保存，正文不丢失；
  // LRU 只据这些元数据调整核心席位，不会在此路由删除或替换任何记忆。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/metadata') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    const scope = body && body.scope === 'global' ? 'global' : 'project';
    if (scope === 'project' && !pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));
    const patch = body && body.patch && typeof body.patch === 'object' ? body.patch : {};
    const { notFound, ...r } = await patchMemoryMetadata(String(body && body.id || ''), scope, cwd, patch);
    return send(res, json(r, r.ok ? 200 : notFound ? 404 : 400));
  }
  // POST /api/memory {memory:{id?,scope,name,description,type,body}, cwd} —— 保存(id 缺省合成,原子写)。
  if (req.method === 'POST' && pathname === '/api/memory') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    const memIn = (body && body.memory) || {};
    // 围栏:saveMemory 把【任何】非 global 的 scope(含缺省、拼错)都当 project 落进 cwd 的项目组,所以这里也一律按「非 global」校验
    // (修前只拦 === 'project',缺省 scope 能绕过去,在围栏外的 cwd 下建出项目目录)。换作用域时旧作用域是 project 也要校验。
    const moveFrom = body && (body.moveFromScope === 'global' || body.moveFromScope === 'project') ? body.moveFromScope : '';
    if ((memIn.scope !== 'global' || moveFrom === 'project') && !pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));
    const proposalSourceSessionId = body && body.proposalId ? String(body.sourceSessionId || '') : '';
    const proposalId = body && body.proposalId ? String(body.proposalId || '') : '';
    if (proposalId) {
      const result = await saveConfirmedNewMemory(proposalSourceSessionId, proposalId, memIn, cwd);
      return send(res, memoryFailureResponse(result, result.ok ? 200 : result.conflict ? 409 : result.missingProposal ? 404 : 400));
    }
    const toScope = memIn.scope === 'global' ? 'global' : 'project';
    const r = moveFrom && moveFrom !== toScope && memIn.id ? await moveMemoryScope({ ...memIn, scope: toScope }, moveFrom, cwd) : await saveMemory(memIn, cwd);
    return send(res, memoryFailureResponse(r, r.ok ? 200 : (r.conflict ? 409 : 400)));
  }
  // R4 Local Memory Graph(设计稿 15-r4-memory-graph.md)。relations 路由须在通配 /api/memory/<id>(下文 DELETE)之前,
  // 否则 path.basename('/api/memory/relations/rel-x')='rel-x' 会误删记忆。模型只 propose;confirm/delete 仅用户。
  // GET /api/memory/relations?cwd=&scope=&includePending= -- 列边(默认仅 confirmed;includePending=true 含 pending)。
  if (req.method === 'GET' && pathname === '/api/memory/relations') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    const sp = new URL(req.url, 'http://x').searchParams;
    const scope = sp.get('scope') === 'global' ? 'global' : 'project';
    const cwdQ = sp.get('cwd') || '';
    let cwd = normalizeCwd(config.defaultWorkspace, config.defaultWorkspace);
    if (cwdQ) { const resolved = normalizeCwd(cwdQ, config.defaultWorkspace); if (pathWithinAnyRoot(path.resolve(resolved), fileAllowedRoots(null, config))) cwd = resolved; }
    const r = await listMemoryRelations(cwd, scope, { includePending: sp.get('includePending') === 'true' });
    return send(res, json(r));
  }
  // R4-S3 GET /api/memory/maintenance?cwd=&scope=&staleDays= -- 确定性聚类 + 过期复核建议。
  // 只读且永不自动删/禁用；内容含项目记忆 id，ROUTE_AUTH + handler 双 token 门。
  if (req.method === 'GET' && pathname === '/api/memory/maintenance') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    const sp = new URL(req.url, 'http://x').searchParams;
    const scope = sp.get('scope') === 'global' ? 'global' : 'project';
    const cwdQ = sp.get('cwd') || '';
    let cwd = normalizeCwd(config.defaultWorkspace, config.defaultWorkspace);
    if (cwdQ) { const resolved = normalizeCwd(cwdQ, config.defaultWorkspace); if (pathWithinAnyRoot(path.resolve(resolved), fileAllowedRoots(null, config))) cwd = resolved; }
    const r = await analyzeMemoryMaintenance(cwd, scope, { staleDays: sp.get('staleDays') });
    try { logEvent({ kind: 'memory_maintenance_scan', scope, clusters: r.stats.clusters, suggestions: r.stats.expirySuggestions }); } catch { /* 审计失败不阻断只读分析 */ }
    return send(res, json(r));
  }
  // POST /api/memory/relations/propose {type,from,to,scope?,evidenceRef?,sourceRunId?,note?,cwd} -- 提议(confirmed:false)。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/relations/propose') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    if (body && body.scope === 'project' && !pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));
    const r = await proposeMemoryRelation(body || {}, cwd);
    return send(res, json(r, r.ok ? 200 : 400));
  }
  // POST /api/memory/relations/confirm {id,cwd} -- 确认(confirmed:true,仅用户)。
  if (req.method === 'POST' && req.headers['x-http-method'] !== 'DELETE' && pathname === '/api/memory/relations/confirm') {
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    const r = await confirmMemoryRelation(String(body && body.id || ''), cwd);
    return send(res, json(r, r.ok ? 200 : 404));
  }
  // DELETE /api/memory/relations/<id> {cwd} -- 删边(仅用户)。须在通配 /api/memory/<id> 之前匹配。
  if (pathname.startsWith('/api/memory/relations/') && (req.method === 'DELETE' || (req.method === 'POST' && req.headers['x-http-method'] === 'DELETE'))) {
    const id = path.basename(pathname); // guards traversal(relations/ 前缀已匹配,id 须过 SKILL_ID_RE)
    const body = await readJsonBody(req);
    const config = await readConfig();
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    const r = await deleteMemoryRelation(id, cwd);
    return send(res, json(r, r.ok ? 200 : 404));
  }
  // DELETE 经 POST /api/memory/<id> + x-http-method:DELETE {scope, cwd}(sessions/playbooks 同款约定)。
  if (pathname.startsWith('/api/memory/') && (req.method === 'DELETE' || (req.method === 'POST' && req.headers['x-http-method'] === 'DELETE'))) {
    const id = path.basename(pathname); // guards traversal
    const body = await readJsonBody(req);
    const config = await readConfig();
    const scope = body && body.scope === 'global' ? 'global' : 'project';
    const cwd = normalizeCwd((body && body.cwd) || config.defaultWorkspace, config.defaultWorkspace);
    if (scope === 'project' && !pathWithinAnyRoot(path.resolve(cwd), fileAllowedRoots(null, config))) return send(res, json({ ok: false, error: 'cwd 不在允许的工作区内' }, 400));   // 对抗轮 P3: 与保存分支同款 root 校验
    const r = await deleteMemory(id, scope, cwd);
    return send(res, json(r, r.ok ? 200 : (r.unlinkFailed ? 500 : 404)));   // 文件还在、删不掉(占用/权限)是 500,不是「找不到」
  }
  if (req.method === 'POST' && pathname === '/api/stop') {
    const body = await readJsonBody(req);
    const sid = safeSessionId(body.sessionId);
    if (!sid) return send(res, apiSessionIdInvalid());
    const receipt = requestSessionExecutionStop(sid, body.expectedExecution, 'stopped');
    if (!receipt.ok) return send(res, apiFailure(receipt.error, {}, receipt.error, 409));
    const { stopped, queuedStopped, alreadyRequested } = receipt;
    // 121-K5(34 号文 §4.4 末条;33 号文 §0 记的那条不对称):管家按的停止进决策日志,用户手按的不进 ——
    // 于是「行动流水」上看得见模型停了哪条线程,看不见人停了哪条。这里补上,形状与 13h 的
    // steward_thread_stop 同款(tool:'user_stop'、mayAct:'user'、basis.origin:'ui_stop')。
    // 与 cancelQueuedTurn 同一条迟绑定纪律(13h 拼在本文件之后,直引它的符号是前向边);
    // **只在真停下了什么之后才记**——什么都没停时那不是一次行动,不该在流水上占一行。
    // await 它是为了让 e2e 能在响应回来之后立刻读到那一行(实现自己也是 fire-and-forget,不会抛)。
    if (!alreadyRequested && (stopped || queuedStopped) && sid && typeof StewardHooks.appendUserStop === 'function') {
      try { await StewardHooks.appendUserStop(sid, { stopped, queuedStopped }); } catch { /* 记账失败绝不影响停止本身 */ }
    }
    return send(res, json({ ok: true, stopped, queuedStopped, execution: receipt.execution }));
  }
  if (req.method === 'POST' && pathname === '/api/provider/compact') {
    // §5.2: native-provider context compaction. Same-origin protected (mutating) like /api/stop and
    // /api/chat/answer — deliberately NOT in needsToken (commander's amendment) to stay consistent.
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(String(body.sessionId || ''));
    if (!sessionId) return send(res, apiSessionIdInvalid());
    if (activeChildren.has(sessionId)) return send(res, json({ ok: false, error: '回合进行中，请先停止或等待完成' }, 409));
    // mode:'summary' = 跳过「L1 够了就停」直接做摘要(缺省 'auto':先 L1,不够再摘要,见 runProviderCompact)。
    return send(res, json(compactAnswer(await runProviderCompactTracked(sessionId, { mode: body.mode }))));
  }
  if (req.method === 'POST' && pathname === '/api/agent/compact') {
    const body = await readJsonBody(req);
    const storedConfig = await readConfig();
    const sessionId = safeSessionId(String(body.sessionId || ''));
    if (!sessionId) return send(res, apiSessionIdInvalid());
    // Native Kimi compaction and external summary reseeding both mutate the same session a live turn
    // owns. Enforce the UI's no-overlap rule at the API boundary to avoid last-writer-wins data loss.
    if (activeChildren.has(sessionId)) return send(res, json({ ok: false, error: '回合进行中，请先停止或等待完成' }, 409));
    const compactSession = await loadSession(sessionId);
    const config = compactSession ? configForSessionEngineRoute(storedConfig, compactSession) : storedConfig;
    // 没选通用压缩模型时,只有带原生压缩的 CLI(适配器 nativeCompact;Kimi)能从这里压;Claude 请用户在 CLI 里打 /compact。
    const nativeCompact = agentCliAdapter(config.agentCliType).nativeCompact;
    const result = config.compactProviderId
      ? await runAgentExternalCompact(sessionId, config, 'manual')
      : (nativeCompact
        ? await nativeCompact.run(sessionId, config, 'manual')
        : { ok: false, error: 'Claude 默认压缩请使用原生 /compact；或先选择通用压缩模型' });
    return send(res, json(compactAnswer(result), result.ok ? 200 : 400));
  }
  if (req.method === 'GET' && pathname === '/api/kimi/status') {
    const config = await readConfig();
    if (config.agentCliType !== 'kimi') return send(res, json({ ok: false, error: '当前不是 Kimi Code 接入' }, 400));
    const u = new URL(req.url, 'http://x');
    const sessionId = safeSessionId(String(u.searchParams.get('sessionId') || ''));
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const session = await loadSession(sessionId).catch(() => null);
    if (!session) return send(res, apiSessionNotFound());
    const status = await kimiSessionStatus(config, session.claudeSessionId, session.claudeSessionModel);
    if (!status.ok) return send(res, json(status, 400));
    // 「打开看一眼」只是读状态,不是这条会话的新活动:走 mutateSession(与活回合/其它改写者按 id 串行,撞撤回会重放)、
    // keepUpdatedAt(不把会话顶到列表最上面),而且状态值与已存的一致就不写(前端每次切会话都会调这里)。
    // 修前:无条件裸 saveSession 刷新 updatedAt、可能与活回合并发整份覆盖、失败被吞。
    let usage = null;
    try {
      await mutateSession(sessionId, fresh => {
        const before = kimiStatusFingerprint(fresh);
        usage = applyKimiStatusToSession(fresh, status);
        if (kimiStatusFingerprint(fresh) === before) return { abort: 'unchanged' };
      }, { writer: 'kimi_status', saveOpts: { keepUpdatedAt: true } });
    } catch (error) {
      // 状态本身已读到,落盘只是缓存:失败不挡响应,但留一条日志而不是吞掉。
      logEvent({ kind: 'kimi_status_persist_failed', sessionId, error: String((error && error.message) || error).slice(0, 200) });
    }
    if (!usage) usage = kimiUsageFromStatus(status);   // 会话期间被删/撤回等没跑到 apply:回读到的状态照样给前端
    return send(res, json({ ...status, usage }));
  }
  // EC-D Wave 65: question, permission, and plan routes live in 13d-core-domain-routes.js.
  await handleInterventionApiRoutes(req, res, pathname); if (res.writableEnded) return;
  if (req.method === 'POST' && pathname === '/api/todo') {
    const body = await readJsonBody(req);
    if (!tokenMatches(body.token)) return send(res, json({ ok: false, error: 'bad token' }, 403));
    return send(res, await CliBusinessHooks.todo(body, { isClosed: () => res.writableEnded || res.destroyed }));
  }
  // ── 第26波b: 任务账本 API。GET 读(header token);POST 改(header token 或 body token —— 后者供 MCP 子进程
  //    的 mission_update 工具 loopback,同 /api/todo 纪律)。action: start(全量设)/update(合并)/stop/check(跑验收)。──
  if (pathname === '/api/mission') {
    const bodyOrQ = req.method === 'GET' ? Object.fromEntries(new URL(req.url, 'http://x').searchParams) : await readJsonBody(req);
    if (!tokenOk(req) && !tokenMatches(bodyOrQ.token)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    return send(res, await CliBusinessHooks.mission(bodyOrQ, { method: req.method, trusted: tokenOk(req) }));
  }
  // ── 第27波:自主性授权书 API。全部 header-token 白名单路由(需 needsToken 命中 + 此处再自查 tokenOk,【绝不】带
  //    body-token 兜底 —— R-P2-2 签发主权律:被注入的模型经 MCP 子进程 loopback 拿的是 body-token,永无签发/撤销能力)。──
  if (pathname === '/api/autonomy/grants') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const sessionId = safeSessionId(q.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    return send(res, json({ ok: true, grants: listGrantsView(sessionId), activeRun: activeDriverRuns.get(sessionId) || null }));
  }
  if (req.method === 'POST' && pathname === '/api/autonomy/grant') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const session = await loadSession(sessionId);
    if (!session) return send(res, apiSessionNotFound());
    const config = await readConfig();
    const norm = normalizeGrant(body, session, config, Date.now());
    if (!norm.ok) return send(res, json({ ok: false, error: norm.error }, 400));
    const g = norm.grant;
    // dry-run:签发瞬间 glob 一次,展示将命中的工作区内文件(所见即所授闭环)。边界内、有限步、best-effort。
    let dryRun = { count: 0, sample: [], truncated: false };
    if (g.tier === 'read' || g.tier === 'edit') {
      try { dryRun = await dryRunGrantFiles(g, 40); } catch { /* best-effort */ }
    }
    // preview 模式:只 normalize + dry-run,【不】入 Map、不发审计/SSE —— 供 UI「预览命中」无副作用。
    if (body.preview === true) {
      return send(res, json({ ok: true, preview: true, grant: { tool: g.tool, tier: g.tier, scope: g.scope, pathGlob: g.pathGlob, cmdAllow: g.cmdAllow, netAllowed: g.netAllowed, maxUses: g.maxUses }, dropped: norm.dropped, dryRun }));
    }
    const list = autonomyGrants.get(sessionId) || [];
    list.push(g);
    autonomyGrants.set(sessionId, list);
    logEvent({ kind: 'autonomy_grant_issued', grantId: g.grantId, sessionId, tool: g.tool, tier: g.tier, scope: g.scope, pathGlob: g.pathGlob, cmdAllow: g.cmdAllow, netAllowed: g.netAllowed, maxUses: g.maxUses, ttlMs: g.ttlMs });
    const reg = activeChildren.get(sessionId);
    if (reg && reg.onEvent) { try { reg.onEvent({ type: 'autonomy_grant', grants: listGrantsView(sessionId) }); } catch { /* stream gone */ } }
    return send(res, json({ ok: true, grant: listGrantsView(sessionId).find(x => x.grantId === g.grantId) || null, dropped: norm.dropped, dryRun }));
  }
  if (req.method === 'POST' && pathname === '/api/autonomy/revoke') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body.sessionId);
    if (!sessionId) return send(res, apiSessionIdInvalid());
    let n = 0;
    if (body.all === true) n = revokeAllGrants(sessionId, 'ui-revoke-all');
    else if (body.grantId) n = revokeGrant(sessionId, String(body.grantId)) ? 1 : 0;
    else return send(res, json({ ok: false, error: '需提供 grantId 或 all:true' }, 400));
    const reg = activeChildren.get(sessionId);
    if (reg && reg.onEvent) { try { reg.onEvent({ type: 'autonomy_grant', grants: listGrantsView(sessionId) }); } catch { /* stream gone */ } }
    return send(res, json({ ok: true, revoked: n, grants: listGrantsView(sessionId) }));
  }
  if (req.method === 'POST' && pathname === '/api/agent-workflow/launch') {
    const body = await readJsonBody(req);
    if (!tokenMatches(body.token)) return send(res, json({ ok: false, error: 'bad token' }, 403));
    return send(res, await CliBusinessHooks.agentLaunch(body, { isClosed: () => res.writableEnded || res.destroyed }));
  }
  if (req.method === 'GET' && pathname === '/api/thread-relays') { await ThreadRelayHooks.route(req, res, pathname); return; }
  if (req.method === 'POST' && pathname === '/api/thread-relays') { await ThreadRelayHooks.route(req, res, pathname); return; }
  // 代理模式 v2:MCP 子进程(Claude/Kimi)的 wait_agents / agent_result 回环(实现见 agentWorkflowLoopbackRoute)。
  if (req.method === 'POST' && pathname === '/api/agent-workflow/wait') return agentWorkflowLoopbackRoute(req, res, 'wait');
  if (req.method === 'POST' && pathname === '/api/agent-workflow/result') return agentWorkflowLoopbackRoute(req, res, 'result');
  // v1.4-OSS 用量/成本看板: read-only aggregation over the append-only usage ledgers. Same gate as the other
  // read-only GETs (agent-runs/checkpoints): self-check tokenOk here; NOT in the needsToken mutating whitelist.
  if (req.method === 'GET' && pathname === '/api/usage/summary') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const rawRange = new URL(req.url, 'http://x').searchParams.get('range') || 'month';
    const range = ['today', 'week', 'month', 'all'].includes(rawRange) ? rawRange : 'month';
    try {
      return send(res, json(await buildUsageSummary(range)));
    } catch {
      // Old install with no ledger / any read error -> empty aggregation, never a 500.
      // 117x-M1 收口:兜底分支的键必须与成功分支【逐个维度对齐】。少一个维度键,消费方在读盘出错那一刻
      // 拿到的就是一个形状不同的载荷 —— 「返回什么取决于走了哪条分支」正是本仓最贵的一类坑。
      // usage-ledger.e2e ⑫ 机械比对两边的 by* 键集合,加了第六个维度却忘了这里,当场红。
      return send(res, json({ ok: true, range, totals: { inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, estimatedTurns: 0, planBasedTurns: 0, costsByCurrency: {} }, byEngine: [], byProvider: [], byModel: [], bySession: [], byDay: [], budget: null }));
    }
  }
  // 第29波(§29c): 运营指标聚合(read-only GET,同 usage/summary 纪律:handler 自查 tokenOk,失败回空聚合)。
  if (req.method === 'GET' && pathname === '/api/ops/metrics') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const daysQ = new URL(req.url, 'http://x').searchParams.get('days');
    try { return send(res, json(await buildOpsMetrics(daysQ))); }
    catch (error) { if (String(error && error.code || '').startsWith('work_data')) return sendError(res, error); return send(res, json({ ok: true, days: 7, interventions: { total: 0, bySource: {} }, missions: { started: 0, budgetExhausted: 0, budgetOverrunRate: 0 } })); }
  }
  // v0.8-S4a: checkpoint query (read-only → same-origin gate is enough; not in needsToken).
  // EC-D Wave 65: Agent Run query, event, and control routes live in 13d-core-domain-routes.js.
  await handleAgentRunApiRoutes(req, res, pathname); if (res.writableEnded) return;
  if (req.method === 'GET' && pathname === '/api/checkpoints') {
    // F2 (安全·泄露面): this GET exposes the file-change history. It is a GET, so it never runs through the
    // mutating auth block above — the token gate MUST be applied here in the handler. The UI's api() always
    // sends the token, so it is unaffected; only tokenless local processes are refused.
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const sessionId = safeSessionId(new URL(req.url, 'http://x').searchParams.get('sessionId')); // F4
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const entries = await journalReadIndex(sessionId);
    // v1.4.1: 附上每条目当前磁盘大小(改动后状态),前端可显示「原 X → 现 Y」的大小变化 + 判定是否值得看 diff。
    const enriched = await Promise.all(entries.map(async e => {
      let currentBytes = null;
      if (e && e.path) { try { const st = await fsp.stat(e.path); currentBytes = st.isFile() ? st.size : null; } catch { currentBytes = null; } }
      const {afterImage,physicalTarget,physicalAnchor,mutationId,...visible} = e || {};
      return { ...visible, currentBytes };
    }));
    const totalBytes = entries.reduce((s, e) => s + (Number(e.bytes) || 0), 0);
    return send(res, json({ ok: true, entries: enriched, totalBytes }));
  }
  // User-clicked handoff to the native editor selected by Windows for code files. POST body:
  // {sessionId,turnSeq,entrySeq?,action:'diff'|'open'}. Omit entrySeq to open every distinct code-file diff
  // in the turn (bounded to 12). Unlike office_open this never hands source files to an arbitrary association:
  // resolvePreferredCodeEditor accepts only known editors/IDEs, preventing `.js` -> WScript execution.
  if (req.method === 'POST' && pathname === '/api/checkpoints/open-external') {
    if (process.platform !== 'win32') return send(res, apiFailure('editor.platform_unsupported', {}, '仅支持 Windows', 400));
    const body = await readJsonBody(req);
    const sessionId = safeSessionId(body && body.sessionId);
    const turnSeq = Number(body && body.turnSeq);
    const hasEntrySeq = body && body.entrySeq !== undefined && body.entrySeq !== null && body.entrySeq !== '';
    const entrySeq = hasEntrySeq ? Number(body.entrySeq) : null;
    const action = body && body.action === 'open' ? 'open' : 'diff';
    if (!sessionId) return send(res, apiSessionIdInvalid());
    if (!Number.isInteger(turnSeq) || turnSeq < 0 || (hasEntrySeq && (!Number.isInteger(entrySeq) || entrySeq < 0))) {
      return send(res, apiFailure('checkpoint.reference_invalid', {}, 'invalid turnSeq or entrySeq', 400));
    }
    if (action === 'open' && !hasEntrySeq) return send(res, apiFailure('checkpoint.reference_invalid', {}, 'entrySeq is required for open', 400));
    const session = await loadSession(sessionId);
    if (!session) return send(res, apiSessionNotFound());
    const config = await readConfig();
    const turnEntries = (await journalReadIndex(sessionId))
      .filter(e => e && Number(e.turnSeq) === turnSeq)
      .sort((a, b) => Number(a.entrySeq) - Number(b.entrySeq));
    let targets = hasEntrySeq ? turnEntries.filter(e => Number(e.entrySeq) === entrySeq) : turnEntries;
    if (!targets.length) return send(res, apiFailure('checkpoint.not_found', {}, 'entry not found', 404));
    if (!hasEntrySeq) {
      const earliestByPath = new Map();
      for (const entry of targets) {
        const key = workspaceBaselinePathKey(entry.path);
        if (!earliestByPath.has(key)) earliestByPath.set(key, entry);
      }
      targets = [...earliestByPath.values()].slice(0, 12);
    }
    const opened = [], failed = [];
    for (const entry of targets) {
      const sourcePath = String(entry.path || '');
      if (!workspaceBaselineIsCodePath(sourcePath)) { failed.push({ entrySeq: entry.entrySeq, reason: '不是支持的代码/文本文件' }); continue; }
      const guard = await guardWorkspacePath(sourcePath, session, config);
      if (!guard.ok) { failed.push({ entrySeq: entry.entrySeq, reason: guard.error }); continue; }
      let exists = false;
      try { exists = (await fsp.stat(guard.absPath)).isFile(); } catch { exists = false; }
      if (entry.op !== 'delete' && !exists) { failed.push({ entrySeq: entry.entrySeq, reason: '当前文件不存在' }); continue; }
      const editor = resolvePreferredCodeEditor(sourcePath);
      if (!editor) { failed.push({ entrySeq: entry.entrySeq, reason: '未检测到安全的本机代码编辑器；请先为任一代码文件选择默认编辑器' }); continue; }
      let spawnSpec;
      if (action === 'open') {
        if (entry.op === 'delete') { failed.push({ entrySeq: entry.entrySeq, reason: '文件已删除，请使用 Diff 查看删除前内容' }); continue; }
        spawnSpec = buildCodeEditorSpawn(editor, 'open', '', guard.absPath);
      } else {
        const materialized = await materializeCheckpointEditorDiff(sessionId, entry, exists ? guard.absPath : '');
        if (!materialized.ok) { failed.push({ entrySeq: entry.entrySeq, reason: materialized.error }); continue; }
        spawnSpec = buildCodeEditorSpawn(editor, 'diff', materialized.beforePath, materialized.afterPath);
        // Generic safe editors have no command-line diff contract. Keep the browser's internal diff as the
        // comparison view and open the meaningful side in the native editor (before for a deletion).
        if (spawnSpec.diffUnsupported) spawnSpec.args = [entry.op === 'delete' ? materialized.beforePath : materialized.afterPath];
      }
      if (!spawnSpec.ok || !await launchCodeEditor(spawnSpec)) {
        failed.push({ entrySeq: entry.entrySeq, reason: spawnSpec.error || '无法启动本机编辑器' });
        continue;
      }
      opened.push({ entrySeq: Number(entry.entrySeq), editor: spawnSpec.editor, mode: spawnSpec.mode,
        source: spawnSpec.source, diffSupported: !spawnSpec.diffUnsupported });
    }
    if (!opened.length) {
      const reason = failed[0] && failed[0].reason || '没有可打开的代码改动';
      return send(res, apiFailure(LEGACY_API_ERROR_CODES.get(reason) || 'editor.open_failed', { failed: failed.length }, reason, 409));
    }
    logEvent({ kind: 'checkpoint_external_open', sessionId, turnSeq, action, opened: opened.length,
      failed: failed.length, editor: opened[0].editor, mode: opened[0].mode });
    return send(res, json({ ok: true, action, opened, failed, limited: !hasEntrySeq && turnEntries.length > targets.length }));
  }
  // v1.4.1: 单条变更的「改动前↔现在」对比。GET /api/checkpoints/diff?sessionId=&turnSeq=&entrySeq=
  // before = 本地 .gz 快照(create 无);after = 当前磁盘文件,包括曾删除又重新创建的文件。文本文件返回内容(前端渲染 diff),
  // 二进制/过大只返回字节数。token-gated(GET 不走上面的变更类鉴权块,此处显式校验)。path 取自我方 journal
  // 索引(非用户输入,零穿越面);内容为工作台自身写过的文件,不新增暴露面(是 /api/file/preview 的严格子集)。
  if (req.method === 'GET' && pathname === '/api/checkpoints/diff') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const sessionId = safeSessionId(q.get('sessionId'));
    if (!sessionId) return send(res, apiSessionIdInvalid());
    const turnSeq = Number(q.get('turnSeq')), entrySeq = Number(q.get('entrySeq'));
    if (!q.get('turnSeq') || !q.get('entrySeq') || !Number.isSafeInteger(turnSeq) || !Number.isSafeInteger(entrySeq) || turnSeq < 0 || entrySeq < 0) {
      return send(res, apiFailure('checkpoint.reference_invalid', {}, 'invalid turnSeq or entrySeq', 400));
    }
    const idx = await journalReadIndex(sessionId);
    const entry = idx.find(e => e && Number(e.turnSeq) === turnSeq && Number(e.entrySeq) === entrySeq);
    if (!entry) return send(res, apiFailure('checkpoint.not_found', {}, 'entry not found', 404));
    const p = String(entry.path || '');
    const session = await loadSession(sessionId);
    const config = await readConfig();
    if (!path.isAbsolute(p)) return send(res, apiFailure('checkpoint.reference_invalid', {}, 'Invalid checkpoint path', 409));
    const gate = await guardFileToolPath(p, {session,config}, {tool:'checkpoint_rollback',write:true,rootSet:'read'});
    if (!gate.ok) return send(res, apiFailure('file.not_in_workspace', {}, 'The checkpoint path is outside the allowed workspace', 403));
    const anchorOf = file => journalTargetAnchor(file).catch(() => ''), anchor = await anchorOf(p);   // the folder may be deleted with the file
    const targetAtStart = await journalPhysicalTarget(p, anchor).catch(() => null);
    const checkedTarget = await journalPhysicalTarget(gate.absPath, await anchorOf(gate.absPath)).catch(() => null);
    const ext = String(path.extname(p).replace(/^\./, '')).toLowerCase();
    const DIFF_TEXT_MAX = 256 * 1024; // 单侧文本上限;超限只给大小
    const textish = PREVIEW_TEXT_EXTS.has(ext) || ext === '' || ext === 'log';
    let beforeBuf = null;
    if (entry.op !== 'create' && !entry.skipped) {
      try { beforeBuf = await journalReadBefore(sessionId, turnSeq, entrySeq); } catch (error) { if (sessionHeadIsWorkDataError(error)) throw error; beforeBuf = null; }
    }
    const {state:afterState,bytes:afterSize,content:afterBuf} = targetAtStart === checkedTarget
      ? await readCheckpointDiffCurrent(gate.absPath,DIFF_TEXT_MAX) : {state:'unavailable',bytes:null,content:null};
    const targetAtEnd = await journalPhysicalTarget(p, anchor).catch(() => null);
    if (targetAtEnd !== targetAtStart) return send(res, apiFailure('checkpoint.reference_invalid', {}, 'The checkpoint directory changed during comparison', 409));
    const looksBinary = b => !!b && b.slice(0, 8192).includes(0);
    const tooBig = b => !!b && b.length > DIFF_TEXT_MAX;
    const beforeState = entry.op === 'create' ? 'missing' : beforeBuf ? 'file' : 'unavailable';
    const out = { ok: true, op: entry.op, path: p, skipped: !!entry.skipped, beforeState, afterState,
      beforeBytes: beforeBuf ? beforeBuf.length : (entry.op === 'create' ? 0 : (Number(entry.bytes) || null)),
      afterBytes: afterSize ?? (afterState === 'missing' ? 0 : null) };
    if (textish && !looksBinary(beforeBuf) && !looksBinary(afterBuf) && !tooBig(beforeBuf) && !tooBig(afterBuf) && !(afterSize > DIFF_TEXT_MAX)) {
      out.isText = true;
      out.before = beforeBuf ? beforeBuf.toString('utf8') : '';
      out.after = afterBuf ? afterBuf.toString('utf8') : '';
      const exactText = (buf, value) => !buf || (Buffer.from(value,'utf8').equals(buf) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value));
      if (q.get('review') === '1' && session && targetAtEnd && typeof entry.ts === 'string' && !entry.skipped && ['create','modify','delete'].includes(entry.op) &&
          beforeState !== 'unavailable' && afterState !== 'unavailable' && exactText(beforeBuf,out.before) && exactText(afterBuf,out.after)) {
        const current = afterState === 'missing' ? {state:'missing'} : journalBytesImage(afterBuf);
        out.reviewToken = CheckpointDiffReviews.issue(sessionId, turnSeq, entrySeq, {...current,
          checkpoint:{path:p, op:entry.op, ts:entry.ts, physicalTarget:targetAtEnd, physicalAnchor:anchor, beforeSha256:beforeBuf ? journalBytesImage(beforeBuf).sha256 : null}});
      }
    } else {
      out.isText = false; out.binary = true;
      // 图片、大文件没法并排看,但原处什么都没有的时候放回去不会盖掉任何东西。
      if (q.get('review') === '1' && session && targetAtEnd && typeof entry.ts === 'string' && !entry.skipped && ['modify','delete'].includes(entry.op) && beforeBuf && afterState === 'missing') {
        out.reviewToken = CheckpointDiffReviews.issue(sessionId, turnSeq, entrySeq, {state:'missing',
          checkpoint:{path:p, op:entry.op, ts:entry.ts, physicalTarget:targetAtEnd, physicalAnchor:anchor, beforeSha256:journalBytesImage(beforeBuf).sha256}});
      }
    }
    return send(res, json(out, 200, {'cache-control':'no-store'}));
  }
  // 118a-fix: 应用内手册阅读器的取文端点。GET /api/help/doc?id=<docId>&lang=<zh-CN|en-US>
  // 只吐 markdown 原文,渲染在前端走既有 marked + sanitizeNode 白名单管线(help-viewer.js)。
  // 鉴权:ROUTE_AUTH 记 token 级(同 /api/file/preview),这里再自查一遍(GET 不过上面的变更类鉴权块)。
  // 第二道闸不是路径包含校验而是【查表】:id 与 lang 都只能命中 HELP_DOC_FILES 里写死的键,命不中即 404;
  // 真正拼进 path.join 的只有常量文件名,请求里的任何字符串都到不了文件系统,穿越面为零。
  // 降级:Slim 包可能不带 docs/ -> 200 {ok:false,error:'help.doc_missing'},前端在应用内解释,
  // 绝不回退成「自己去某个路径打开文件」。
  if (req.method === 'GET' && pathname === '/api/help/doc') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const id = String(q.get('id') || '');
    const variants = Object.prototype.hasOwnProperty.call(HELP_DOC_FILES, id) ? HELP_DOC_FILES[id] : null;
    if (!variants) return send(res, apiFailure('help.doc_unknown', {}, 'unknown help document id', 404));
    let lang = String(q.get('lang') || '');
    if (!HELP_DOC_LANGS.includes(lang)) {
      // 没显式指定语言就跟随配置;config.locale 可能是 'auto' 或非法值,一律回落中文。
      const config = await readConfig().catch(() => null);
      const configured = config ? String(config.locale || '') : '';
      lang = HELP_DOC_LANGS.includes(configured) ? configured : 'zh-CN';
    }
    const fileName = variants[lang];
    const target = path.join(helpDocsDir(), fileName); // fileName 来自白名单常量,不是请求数据
    let raw = null;
    try { raw = await fsp.readFile(target); } catch { raw = null; }
    if (!raw) return send(res, json({ ok: false, error: 'help.doc_missing', id, lang }));
    const truncated = raw.length > HELP_DOC_MAX_BYTES;
    let markdown = (truncated ? raw.subarray(0, HELP_DOC_MAX_BYTES) : raw).toString('utf8');
    // 截断按整行收口:按字节切可能把一个多字节字符劈开,丢掉尾行比留半个字符干净。
    if (truncated) markdown = markdown.slice(0, Math.max(0, markdown.lastIndexOf('\n')));
    const available = HELP_DOC_LANGS.filter(l => variants[l]);
    return send(res, json({ ok: true, id, lang, available, title: helpDocTitle(markdown, fileName),
      markdown, bytes: raw.length, truncated }));
  }
  // 118d: POST /api/open-path {target}. 帮助菜单的「打开数据目录 / 日志目录 / 工作文件夹 / 手册目录」。
  // 鉴权:ROUTE_AUTH 记 token 级(同 /api/file/reveal),这里再自查一遍作纵深。
  // 校验:target 必须命中 OPEN_PATH_TARGETS 这张源码枚举 -- 客户端【不能传路径】,所以既没有穿越面,
  // 也没有「target:'data;calc'」这类注入面(枚举外的值在拼路径之前就 400 掉了)。
  if (req.method === 'POST' && pathname === '/api/open-path') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const body = await readJsonBody(req).catch(() => ({}));
    const target = typeof (body && body.target) === 'string' ? body.target : '';
    if (!OPEN_PATH_TARGETS.includes(target)) {
      return send(res, apiFailure('openPath.target_unknown', {}, '只能打开如意自己的几个固定位置,不接受任意路径', 400));
    }
    if (process.platform !== 'win32') return send(res, json({ ok: false, error: '仅支持 Windows' }));
    const sessionId = safeSessionId(body && body.sessionId);
    const session = sessionId ? await loadSession(sessionId) : null;
    const dir = openPathTargetDir(target, session);
    if (!dir) {
      // 只可能是 workspace:当前会话还没有工作文件夹。给人话,不给路径。
      return send(res, apiFailure('openPath.workspace_missing', {}, '这个会话还没有选工作文件夹,先在上方选一个再打开', 400));
    }
    let exists = false;
    try { exists = fs.existsSync(dir); } catch { exists = false; }
    if (!exists) return send(res, apiFailure('openPath.missing', { target }, '这个位置暂时还不存在,等如意用一会儿再试', 404));
    const started = DesktopShell.revealInExplorer(dir, 'open');
    if (!started) return send(res, json({ ok: false, error: '无法打开资源管理器(系统未提供 PowerShell/Explorer)' }));
    logEvent({ kind: 'open_path', target, pathLen: dir.length });
    return send(res, json({ ok: true, target }));
  }
  // 118d: GET /api/logs/tail?lines=N. 应用内看日志(等宽只读面板 + 「复制全部」发给支持人员)。
  // 鉴权:ROUTE_AUTH 记 token 级;GET 不过变更类鉴权块,这里必须自查(与 /api/audit 同一纪律)。
  // 只读服务端自己的日志:文件名由 latestLogFile() 在已知目录里按固定正则挑,请求里只有一个数字 lines,
  // 上限 LOG_TAIL_MAX_LINES;没有日志文件时 200 降级(前端在应用内解释),不 500 也不回退成给路径。
  if (req.method === 'GET' && pathname === '/api/logs/tail') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const asked = Number.parseInt(q.get('lines') || '', 10);
    const wanted = Number.isFinite(asked) ? Math.min(Math.max(asked, 1), LOG_TAIL_MAX_LINES) : LOG_TAIL_DEFAULT_LINES;
    try {
      const { assert: assertSource, check: checkSource, ...view } = await readLogTailSnapshot(wanted);
      return send(res, json({ ok: true, ...view }));
    } catch (e) {
      if (String(e && e.code || '').startsWith('work_data')) return sendError(res, e);
      if (e.code !== 'logs.none') logEvent({ kind: 'logs_tail_failed', error: String(e && e.message || e) });
      return send(res, json({ ok: false, error: e.code === 'logs.none' ? 'logs.none' : 'logs.read_failed', maxLines: LOG_TAIL_MAX_LINES }));
    }
  }
  // v0.9-S4 (C4): local file PREVIEW. GET /api/file/preview?path=&sessionId= — returns file content for the
  // 「产物」gallery + file tree. Token-gated (needsToken whitelist above) AND re-checked here (GETs never run
  // through the mutating auth block). SECOND闸: `path` must be absolute and resolve INSIDE one of the session's
  // allowed roots (cwd ∪ defaultWorkspace ∪ recentWorkspaces ∪ dataRoot) — else 403. This prevents a
  // token-holding page from reading arbitrary files (C:\Windows\win.ini etc.). See fileAllowedRoots.
  if (req.method === 'GET' && pathname === '/api/file/preview') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const rawPath = q.get('path') || '';
    if (!rawPath) return send(res, apiFailure('file.path_required', {}, 'path is required', 400));
    const sessionId = safeSessionId(q.get('sessionId')); // may be null (session-less preview still allowed if in a global root)
    const session = sessionId ? await loadSession(sessionId) : null;
    const config = await readConfig();
    const target = await previewTarget(rawPath, q.get('relativeToSession') === '1', session, config);
    if (!target) return send(res, apiFailure('file.path_not_absolute', {}, 'path must be absolute', 400));
    const roots = fileAllowedRoots(session, config);
    // 安全走查 W1:非本机 UNC 在 realpath(会去连对方主机)之前拒,除非落在用户配置的 UNC 工作区里。
    if (await remoteUncDenialResolved([rawPath, target], session, config)) return send(res, apiFailure('file.not_in_workspace', {}, 'path not in an allowed workspace', 403));
    // v0.9 F3: check the REALPATH (symlink-resolved) target, not the lexical path. A symlink living inside an
    // allowed root but pointing OUTSIDE it would otherwise pass the lexical containment check and leak an
    // arbitrary file. ENOENT/EPERM (missing/unresolvable) → fall back to `target` so readFilePreview surfaces a
    // normal "not found". Resolve the roots too so a root that is itself a symlink still matches.
    const real = await fsp.realpath(target).catch(() => target);
    // 审计 P1(对抗轮补漏): preview 端点原来只做 fileAllowedRoots+realpath 包含校验,不查敏感表 —— 「file_read
    // runtime.json 拿 token → 用 token 打 preview 读 config.json」的链由此成立。这里与文件工具同源拒绝敏感控制面文件。
    await ensureDataRootReal();
    const made = await madeForProject(target, real, { session }, config);   // 组件替这个项目做的结果(例如配音)
    if (!made && (isSensitiveDataPath(target) || isSensitiveDataPath(real))) {
      return send(res, json({ ok: false, error: '该路径属于应用内部数据(配置/会话/记忆等),已禁止预览' }, 403));
    }
    if (await isSensitiveHardlinkAlias(real)) {   // 安全走查 S7:config.json / runtime.json 的硬链接别名
      return send(res, apiFailure('file.internal_data', {}, '该路径属于应用内部数据(配置/会话/记忆等),已禁止预览', 403));
    }
    const realRoots = await Promise.all(roots.map(r => fsp.realpath(r).catch(() => r)));
    if (!made && !pathWithinAnyRoot(real, realRoots) && !await RuyiHyperLink.studioMedia(real, config)) {
      // 防任意文件读取:第二道闸(GET-token 之外)。不在任何允许根下 → 403。
      return send(res, apiFailure('file.not_in_workspace', {}, 'path not in an allowed workspace', 403));
    }
    try {
      if (q.get('playback') === '1') {
        const types = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };
        const mime = types[path.extname(real).toLowerCase()]; if (!mime) return send(res, apiFailure('file.playback_format', {}, 'Unsupported media format', 415));
        const handle = await fsp.open(real, 'r');
        try {
          const st = await handle.stat(), version = Math.round(st.mtimeMs) + '-' + st.size;   // 播放器记着它放的是哪一版;version=1 只问现在是哪一版
          if (q.get('version') === '1' && st.isFile()) return send(res, json({ ok: true, version }));
          if (!st.isFile() || !st.size || st.size > 128 * 1024 * 1024) {
            return send(res, apiFailure('file.playback_size', {}, 'Expected 1 byte to 128 MiB', 413));
          }
          res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-file-version': version, 'content-length': String(st.size) });
          await require('node:stream/promises').pipeline(handle.createReadStream({ end: st.size - 1, autoClose: false }), res);
          return;
        } catch (error) {
          if (res.headersSent) { res.destroy(); return; }
          throw error;
        } finally { await handle.close(); }
      }
      return send(res, json(await readFilePreview(target, null, q.get('known') || '')));
    } catch (e) {
      return send(res, json({ ok: false, error: String(e && e.message || e) }, 500));
    }
  }
  // v1.0.2-S3: 在资源管理器中打开/定位文件。POST /api/file/reveal {sessionId, path, mode:'open'|'select'}.
  // 安全命门:path 经 fs.realpath 解析后须位于该 session 工作区(cwd)或 dataRoot 下(guardWorkspacePath —
  // 与 /api/file/preview 同一护栏), 文件必须存在。执行绝不走 shell(命令注入面), 用 cp.spawn('explorer.exe',…,
  // {detached, stdio:'ignore'}).unref()。非 win32 → {ok:false,error:'仅支持 Windows'}。token 白名单已加。
  if (req.method === 'POST' && pathname === '/api/file/reveal') {
    if (process.platform !== 'win32') return send(res, json({ ok: false, error: '仅支持 Windows' }));
    const body = await readJsonBody(req);
    const mode = (body && body.mode === 'select') ? 'select' : 'open';
    const rawPath = body && typeof body.path === 'string' ? body.path : '';
    const sessionId = safeSessionId(body && body.sessionId);
    const session = sessionId ? await readSessionRouteHead(sessionId) : null;
    const config = await readConfig();
    // 设置页与存储页的「打开文件夹」:随包组件的作品文件夹。路径由服务端算,页面只说是哪个组件。
    const place = /^components(?:\/([a-z0-9][a-z0-9-]{0,39}))?$/.exec(String(body?.place || ''));
    if (place) {
      const folder = place[1] ? componentWorkDir(place[1]) : componentWorkRoot();
      if (!(await fsp.stat(folder).catch(() => null))?.isDirectory()) return send(res, json({ ok: false, error: '文件不存在' }, 404));
      return send(res, json(DesktopShell.revealInExplorer(path.join(folder, path.sep), 'open') ? { ok: true } : { ok: false, error: '无法打开资源管理器(系统未提供 PowerShell/Explorer)' }));
    }
    let targetPath = rawPath;
    if (body?.relativeToSession === true && rawPath && !path.isAbsolute(rawPath)) {
      const cwd = session?.cwd || (session && config.defaultWorkspace);
      if (!cwd || !path.isAbsolute(cwd) || /^[a-z]:/i.test(rawPath)) return send(res, json({ ok: false, error: '无法确定此链接所属的工作目录' }, 400));
      targetPath = path.resolve(cwd, rawPath);
    }
    const guard = await guardWorkspacePath(await DataBackupHooks.current?.(targetPath) || targetPath, session, config, { results: true });
    if (!guard.ok) return send(res, json({ ok: false, error: guard.error }, guard.code === 'bad-path' ? 400 : 403));
    // 文件必须存在(realpath 已解析符号链接;此处确认目标本身在盘上)。
    let stat = null;
    try { stat = await fsp.stat(guard.absPath); } catch { /* missing */ }
    if (!stat) return send(res, json({ ok: false, error: '文件不存在' }, 404));
    // buildRevealSpawn 仍是「模式决策」的权威:决定 open vs select + 对可执行/脚本扩展名把 open 降级为 select。
    // 但【执行】改走 revealInExplorer(前台助手),不再直接 spawn explorer(后台服务直接 spawn 会开在浏览器后面)。
    const spawnSpec = stat.isDirectory() ? { mode, degraded: false } : buildRevealSpawn(mode, guard.absPath);
    const absoluteTarget = stat.isDirectory() && mode === 'open' ? path.join(guard.absPath, path.sep) : guard.absPath;
    const okStarted = DesktopShell.revealInExplorer(absoluteTarget, spawnSpec.mode);
    if (!okStarted) return send(res, json({ ok: false, error: '无法打开资源管理器(系统未提供 PowerShell/Explorer)' }));
    logEvent({ kind: 'file_reveal', sessionId: sessionId || '', mode: spawnSpec.mode, degraded: !!spawnSpec.degraded, pathLen: guard.absPath.length });
    // 把关加固:可执行/脚本类「打开」被降级为「定位」时明确告知前端(前端可提示用户)。
    return send(res, json(spawnSpec.degraded
      ? { ok: true, degradedTo: 'select', note: '出于安全考虑,可执行/脚本文件不会直接打开,已改为在资源管理器中定位。' }
      : { ok: true }));
  }
  // 49f(A1): MCP 域路由抽至 13b-api-domain-routes.js(import-folder/import-config scan|apply)。
  await handleMcpApiRoutes(req, res, pathname); if (res.writableEnded) return; // send 无返回值,以响应已结束为命中信号
  // v0.9-S8 (§4 B4): 审计中心 — merged read-only timeline of workbench NDJSON logs + desktop MCP audit_tail.
  // GET /api/audit?limit=&source=&type= . This is a GET, so it NEVER runs through the mutating auth block;
  // the token gate MUST be applied HERE in the handler (the S0 lesson — same as /api/checkpoints & preview).
  // Paths & commands live in these records, so it is token-gated at the checkpoints sensitivity level.
  if (req.method === 'GET' && pathname === '/api/audit') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const limit = q.get('limit'); // collectAudit clamps to 1..500 (default 100)
    const sourceRaw = q.get('source');
    const sourceFilter = (sourceRaw === 'workbench' || sourceRaw === 'desktop') ? sourceRaw : null;
    const typeFilter = (q.get('type') || '').trim() || null;
    const config = await readConfig();
    try {
      return send(res, json(await collectAudit(config, { limit, sourceFilter, typeFilter })));
    } catch (e) {
      if (String(e && e.code || '').startsWith('work_data')) return sendError(res, e);
      return send(res, json({ ok: false, error: String(e && e.message || e) }, 500));
    }
  }
  // v1.9 数据管家: 存储管理(专家界面「存储」页签)。GET 在 handler 内自查 token(同 /api/audit 纵深纪律);
  // 两个 POST 由 ROUTE_AUTH 表的 token 级把门。清理全部 best-effort,慢盘/失败不 500(sweep 内部全静默,
  // 只有 stats 聚合异常才落 500)。
  if (req.method === 'GET' && pathname === '/api/storage/summary') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    try {
      const stats = await collectStorageStats(config);
      await maybeRecordStorageTrend(stats); // 第40波:summary 与 metrics 共用趋势追点(≥1h 节流)
      return send(res, json(stats));
    } catch (e) {
      return send(res, json({ ok: false, error: String(e && e.message || e) }, 500));
    }
  }
  // 第40波:性能观测面(只读;请求耗时环形 + 进程/子进程内存 + 存储趋势)。
  if (req.method === 'GET' && pathname === '/api/metrics') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    const config = await readConfig();
    try {
      return send(res, json(await buildMetricsPayload(config)));
    } catch (e) {
      return send(res, json({ ok: false, error: String(e && e.message || e) }, 500));
    }
  }
  // 49f(A1): checkpoint·storage 域路由抽至 13b-api-domain-routes.js。
  await handleCheckpointApiRoutes(req, res, pathname); if (res.writableEnded) return;
  // 49f(A1): steer 域路由抽至 13b-api-domain-routes.js。
  await handleSteerApiRoute(req, res, pathname); if (res.writableEnded) return;
  // 127-114b: audio 域路由(/api/audio/transcribe)同住 13b-api-domain-routes.js —— 13→13b 既有边,零新边。
  await handleAudioApiRoutes(req, res, pathname); if (res.writableEnded) return;
  // 第53波 EC-B(53b): overlay 离线更新域路由抽至 13c-overlay-routes.js(precheck/apply/rollback/status,编排 Manage-Overlay.ps1)。
  await handleOverlayApiRoutes(req, res, pathname); if (res.writableEnded) return;
  // 第116波116b(27号文§11.3): 管家 /api/steward/* 域路由住 13g-steward.js(拼接顺序在本文件【之后】)。
  // 直接写函数名会成为新的前向边,故经 06i 的延迟绑定命名空间挂接(13 → 06i 是后向边);13g 加载时
  // Object.assign(StewardHooks, {...}) 填充实现,未填充(理论上不可能)时本行是无操作。
  if (typeof StewardHooks.handleApiRoutes === 'function') { await StewardHooks.handleApiRoutes(req, res, pathname); if (res.writableEnded) return; }
  // 第121波 K2a(34 号文 §6.1): GET /api/events/stream 住 13r-event-stream.js(拼接顺序在本文件【之后】)。
  // 同 StewardHooks 纪律 —— 直接写函数名会是新前向边,故经 00-boot 的延迟绑定命名空间挂接。
  // 命中信号是 headersSent 而不是 writableEnded:SSE 连接【故意不 end】,一直开着流事件,
  // writableEnded 永远是 false,只看它会让这条请求继续往下走、最后撞上 404 那行的二次 writeHead。
  if (typeof EventStreamHooks.handleApiRoutes === 'function') { await EventStreamHooks.handleApiRoutes(req, res, pathname); if (res.headersSent || res.writableEnded) return; }
  // 第123波 M1(37 号文 §3.3): 定时任务六条域路由住 13s-scheduler.js(拼接顺序在本文件【之后】)。
  // 接法沿 13b/13c/13d —— 直调函数名,构成一条【前向边】13 → 13s,已登记进
  // src/module-dependency-policy.json 的 allowedForwardEdges 并附来路。为什么不走 Hooks 迟绑定:
  // 那三条域路由的先例就是直调,路由清册的扫描器也按 `await handleXxxApiRoutes(` 这个形状认委派行;
  // 再造一个 Hooks 只会让清册多一个看不见的入口(13g/13r 走 Hooks 是因为它们【必须】,不是偏好)。
  await handleSchedulerApiRoutes(req, res, pathname); if (res.writableEnded) return;
  if (req.method === 'POST' && pathname === '/api/upload') {
    const body = await readJsonBody(req), uploadConfig = await readConfig();
    if (uploadConfig.workDataEncryptionV1 === true) {
      // Encryption is on: the attachment must never touch the disk as plaintext.
      // The sealed writer lives in a transport module loaded after this one
      // (13ax), reached through a hook namespace so 13 keeps no static edge to it.
      if (typeof WorkDataAttachmentUploadHooks === 'undefined' || typeof WorkDataAttachmentUploadHooks.sealUpload !== 'function') {
        return send(res, apiFailure('upload.sealed_unavailable', {}, 'attachment could not be sealed', 503));
      }
      let sealedFile;
      try { sealedFile = await WorkDataAttachmentUploadHooks.sealUpload(body); }
      catch (error) { return send(res, apiFailure('upload.sealed_unavailable', {}, 'attachment could not be sealed', 503)); }
      if (!sealedFile) return send(res, apiFailure('upload.empty', {}, 'attachment is empty', 400));
      return send(res, json({ ok: true, file: sealedFile }));
    }
    const file = await makeAttachmentRecord(body);
    // 127-114c②:音频附件尽力转写(函数内部绝不 throw —— 未配置零行为,失败只落 transcribeError,
    // 文件已落盘可下载,转写是增量)。13→13b 既有边,委派行形状同下楼几条域路由。
    await maybeTranscribeAudioAttachment(file);
    // v1.9:图片附件预处理(OCR 文本兜底 / 超限压缩派生件;两函数内部各自零 throw,绝不挡上传)。
    await maybeOcrImageAttachment(file);
    await maybeCompressImageAttachment(file);
    return send(res, json({ ok: true, file }));
  }
  if (typeof MediaImageHooks.handleApiRoutes === 'function' && await MediaImageHooks.handleApiRoutes(req, res, pathname)) return;
  // 图片/附件回显:读取 makeAttachmentRecord 写下的上传件原字节(聊天气泡里的图片缩略图/大图)。
  // 只读内容型 GET:token 门 + handler 自查(同 /api/file/preview 纵深);第二道闸把目标锁死在
  // uploads 根内(词法 + realpath 双校验,符号链接也逃不出),服务面 = 工作台自己写过的上传目录。
  if (req.method === 'GET' && pathname === '/api/upload/content') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const q = new URL(req.url, 'http://x').searchParams;
    const id = String(q.get('id') || '');
    const name = String(q.get('name') || '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return send(res, apiFailure('upload.id_invalid', {}, 'invalid upload id', 400));
    // name 只许纯 basename(无分隔符/无 ..);与 makeAttachmentRecord 的 safeName 同域。
    if (!name || name.length > 255 || name !== path.basename(name) || name === '.' || name === '..') {
      return send(res, apiFailure('upload.name_invalid', {}, 'invalid attachment name', 400));
    }
    // Sealed attachments (encryption on): resolve through the transport hook before
    // any raw-path containment check, because a sealed attachment has no raw file.
    const downloadConfig = await readConfig();
    if (downloadConfig.workDataEncryptionV1 === true && typeof WorkDataAttachmentUploadHooks !== 'undefined'
      && typeof WorkDataAttachmentUploadHooks.info === 'function' && typeof WorkDataAttachmentUploadHooks.read === 'function') {
      let info = null;
      try { info = await WorkDataAttachmentUploadHooks.info(id); } catch { info = null; }
      if (info) {
        const sealedHeaders = { 'content-type': info.mime, 'cache-control': 'private, max-age=86400', 'accept-ranges': 'bytes' };
        const header = req.headers && req.headers.range;
        try {
          if (!header) {
            const whole = await WorkDataAttachmentUploadHooks.read({ id, start: 0, end: info.totalBytes });
            return send(res, { status: 200, headers: { ...sealedHeaders, 'content-length': String(whole.bytes.length) }, body: whole.bytes });
          }
          const range = singleByteRange(header, info.totalBytes);
          if (!range) return send(res, { status: 416, headers: { ...sealedHeaders, 'content-range': 'bytes */' + info.totalBytes }, body: '' });
          const part = await WorkDataAttachmentUploadHooks.read({ id, start: range.start, end: range.end + 1 });
          return send(res, { status: 206, headers: { ...sealedHeaders, 'content-range': `bytes ${range.start}-${range.end}/${info.totalBytes}`, 'content-length': String(part.bytes.length) }, body: part.bytes });
        } catch (error) { return send(res, apiFailure('upload.not_found', {}, 'attachment not found', 404)); }
      }
    }
    const uploadsRoot = await fsp.realpath(paths.uploads).catch(() => paths.uploads);
    const target = path.resolve(path.join(paths.uploads, id, name));
    if (!pathWithinRoot(target, path.normalize(paths.uploads))) return send(res, apiFailure('upload.not_found', {}, 'attachment not found', 404));
    const real = await fsp.realpath(target).catch(() => null);
    if (!real || !pathWithinRoot(real, uploadsRoot)) return send(res, apiFailure('upload.not_found', {}, 'attachment not found', 404));
    let buffer = null;
    try { buffer = await fsp.readFile(real); } catch { buffer = null; }
    if (!buffer) return send(res, apiFailure('upload.not_found', {}, 'attachment not found', 404));
    const baseHeaders = { 'content-type': contentTypeFor(name), 'cache-control': 'private, max-age=86400', 'accept-ranges': 'bytes' };
    const range = req.headers && req.headers.range;
    if (!range) return send(res, { status: 200, headers: { ...baseHeaders, 'content-length': String(buffer.length) }, body: buffer });
    // Single-range only; unknown units, multiple ranges and unsatisfiable bounds
    // answer 416 with `bytes */size` instead of silently serving the whole file.
    const parsed = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    let start = -1, end = -1;
    if (parsed && buffer.length > 0) {
      const [, from, to] = parsed;
      if (from === '' && to === '') { start = -1; }
      else if (from === '') { const suffix = Number(to); if (Number.isSafeInteger(suffix) && suffix > 0) { start = Math.max(0, buffer.length - suffix); end = buffer.length - 1; } }
      else {
        start = Number(from); end = to === '' ? buffer.length - 1 : Number(to);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) start = -1;
        else { end = Math.min(end, buffer.length - 1); if (end < start || start >= buffer.length) start = -1; }
      }
    }
    if (start < 0 || end < start || end >= buffer.length) return send(res, { status: 416, headers: { ...baseHeaders, 'content-range': 'bytes */' + buffer.length }, body: '' });
    const slice = buffer.subarray(start, end + 1);
    return send(res, { status: 206, headers: { ...baseHeaders, 'content-range': `bytes ${start}-${end}/${buffer.length}`, 'content-length': String(slice.length) }, body: slice });
  }
  if (req.method === 'POST' && pathname === '/api/chat/stream') return openTurn(res, () => streamChat(req, res));
  if (req.method === 'POST' && pathname === '/api/chat/say') return openTurn(res, () => ThreadHooks.say(req, res));   // 3.2:人对线程说话的唯一入口(13br)
  if (req.method === 'GET' && pathname === '/api/chat/follow') return ThreadHooks.follow(req, res);   // 3.3:看着别处起的回合,一个事件一行(13bs)
  if (req.method === 'POST' && pathname === '/api/steward/relay') return openTurn(res, () => ThreadHooks.say(req, res, { whenIdle: 'run' }));   // 3.1 的右栏发话口:更新后没刷新的旧网页还往这里发,只留 3.2 这一版
  if (req.method === 'POST' && pathname.startsWith('/api/tools/')) {
    const body = await readJsonBody(req), name = pathname.split('/').pop();
    // v0.8-S4a: a direct tool call may carry `sessionId` (and optionally `turnSeq`) so file mutations
    // checkpoint under that session. With sessionId only, turnSeq is read from the session file; an explicit
    // turnSeq pins the entry to a specific turn (used by e2e to exercise cross-turn rollback). Absent →
    // journalSessionCtx resolves to no context and journaling silently no-ops. Extra keys are ignored by the file tools.
    const ctx = body && body.sessionId ? { sessionId: String(body.sessionId), ...(Number.isFinite(Number(body.turnSeq)) && body.turnSeq !== '' && body.turnSeq != null ? { turnSeq: Number(body.turnSeq) } : {}) } : null;
    // v1.1-W2 (T1): thread session+config into ctx so http_download can guard its dest against the session's
    // write roots (guardDownloadDest → guardFileToolPath, 安全审计 #3). Best-effort; a load failure just falls
    // back to the config read from disk inside guardFileToolPath, never blocking the other tools.
    if (ctx) {
      if (body.memoryLiveRead === true && ['workbench_memory_list', 'workbench_memory_read'].includes(name)) ctx.memoryLiveRead = true;
      try {
        ctx.config = await readConfig();
        const s = await loadSession(ctx.sessionId).catch(() => null);
        if (s) ctx.session = s;
      } catch { /* degrade gracefully */ }
    }
    // 未知工具名是 404,不是服务端故障(修前 toolCall 抛「Unknown tool」→ 500 + http_unhandled;
    // 原型链上的名字如 constructor 更会在 entry.handler 上抛 TypeError)。
    if (!Object.prototype.hasOwnProperty.call(TOOL_HANDLERS, name)) {
      return send(res, apiFailure('tool.unknown', { name, ...(({ didYouMean, hint }) => ({ didYouMean, hint }))(unknownToolError(name).toolFailure) }, `Unknown tool: ${name}`, 404));
    }
    let result;
    try { result = await toolCall(name, body, ctx); }
    catch (error) {
      // 工具自己抛的普通 Error(「pattern is required」「url must start with http://」、ENOENT 之类)是这次调用
      // 的参数/对象有问题 → 400 tool.failed。编程错误(TypeError/ReferenceError…)与自带状态码的照旧交给顶层:
      // 500 + http_unhandled 日志,真 bug 不被 400 掩掉。
      const programming = error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError || error instanceof RangeError;
      if (!error || programming || error.statusCode) throw error;
      return send(res, apiFailure('tool.failed', { name }, String(error.message || error), 400));
    }
    // 审计 N5:toolCall 的入参校验以结果对象回(invalid-arguments),HTTP 面仍按修前口径 —— 参数错是 400 tool.failed,不是 200。
    if (result && result.ok === false && result.code === 'invalid-arguments') return send(res, apiFailure('tool.failed', { name, ...(typeof result.argsGuide === 'string' ? { argsGuide: result.argsGuide } : {}) }, String(result.error || 'invalid arguments'), 400));   // 代叫参数错递的骨架别在 HTTP 面丢掉
    return send(res, json({ ok: true, result }));
  }
  return send(res, apiFailure('api.route_not_found', {}, 'Not found', 404));
}

// One listen attempt on an explicit port. Extracted from listenWithFallback so the 118c fallback scan can
// reuse it. A failed listen leaves the server unbound, so calling it again on another port is legal.
function listenOnce(server, port, host) {
  return new Promise((resolve, reject) => {
    const onErr = e => { server.removeListener('listening', onOk); reject(e); };
    const onOk = () => { server.removeListener('error', onErr); resolve(); };
    server.once('error', onErr);
    server.once('listening', onOk);
    server.listen(port, host);
  });
}

// 118c: 原端口拿不到时,顺序试 port+1 .. port+PORT_FALLBACK_SPAN,再试 PORT_FALLBACK_FAR,最后让系统挑(端口 0);
// Windows 一次保留一百个端口,后面九个往往在同一段里。远处那几个是固定的,几次启动之间地址不变(页面存在浏览器里的
// 模板和没发出的话按地址分开)。第一个能监听的就用它,并把
// 「原端口 -> 实际端口」登记进 START_NOTICE 让前端顶部条说清楚(「已改用 8766(原 8765 被占用)」)。
// 全部不可用才抛错,错误带上 ruyiStartErrorKind 供 startServer 写 last-start-error.json。
// 返回值是【实际】端口:runtime.json、控制台 URL、--open 一律用它,不存在「文件写 8765 实际在 8766」的分裂。
async function listenOnNextFreePort(server, port, host, why) {
  const near = Array.from({ length: PORT_FALLBACK_SPAN }, (_, i) => port + 1 + i).filter(next => next <= 65535);
  for (let candidate of [...near, ...PORT_FALLBACK_FAR, 0]) {
    try {
      await listenOnce(server, candidate, host);
      candidate = server.address().port;
      START_NOTICE.portFallback = { requested: port, actual: candidate };
      console.log(`[port] :${port} unavailable (${why}) -- listening on :${candidate} instead.`);
      return candidate;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    }
  }
  const error = new Error(`${why} 随后自动改用的 ${port + 1}-${port + PORT_FALLBACK_SPAN} 等端口也全部不可用。`);
  error.ruyiStartErrorKind = 'port-unavailable';
  throw error;
}

// Listen; on a port that cannot be had never kill the holder -- hand over to listenOnNextFreePort (118c).
// 3.1 精简:修前的「接管陈旧实例」链(freeStalePort / pidsOnPort / killPid …)自 62 号所有权闸起已无调用点,整段删除。
async function listenWithFallback(server, port, host, config) {
  const attempt = () => listenOnce(server, port, host);
  try { await attempt(); return port; }
  catch (e) {
    // EACCES:Windows 保留了这个端口,或一个服务在全部地址上独占着它。和「被占用」一样,换一个端口。
    if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    // 62: ownership is decided before recovery by the data-directory IPC gate.
    // A listening process is never made "stale" by a runtime.json record; do not kill it.
    return await listenOnNextFreePort(server, port, host,
      `端口 ${port} 已被占用或被系统保留，没有结束任何进程。`);
  }
}

// 118c: 启动失败必须在【应用里】看得见,而不是只打在一个用户根本没打开的终端上。
// 这层薄包装把三类致命失败落成 <data>/last-start-error.json(人话 + 下一步),
// 下一次成功启动由 startServerInner 读出来交给前端顶部条;console 输出与退出码一字未改。
async function listenForWorkbenchServe(server, port, host, config, opts) {
  const strict = typeof WorkDataMaintenanceRuntimeHooks.strictSamePort === 'function' && WorkDataMaintenanceRuntimeHooks.strictSamePort(opts) === true;
  if (strict) { await listenOnce(server, port, host); return port; }
  return listenWithFallback(server, port, host, config);
}

async function startServer(opts) {
  if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.connect)await DesktopLifetimeHooks.connect();
  // S13:绑定地址的合法性是命令行用法问题,不是「启动失败」—— 在 try 之外判,拒绝时不落 last-start-error.json(否则下次成功启动
  // 顶部条会冒出一条「再启动一次通常就好」的误导文字),也不碰数据目录。
  const bindHost = resolveBindHost(opts);
  // Acquire before any recovery, imports, index invalidation, or startup error writes.
  // Only the real pending legacy migration also owns its destination; mkdir(next) here
  // would disable migration, so canonicalRoot resolves absent leaves via their real ancestor.
  const roots = [dataRoot()];
  const defaults = defaultDataRoots();
  const old = lstatOrNull(defaults.legacy);
  // A live boot-root preference already names the serving root: the default pair is not
  // this launch's source, so neither legacy nor next may join ownership and no migration runs.
  const bootRootPreference = dataRootSource() === 'preference';
  const migrate = isDirectServeInvocation() && !process.env.RUYI_HOME && !process.env.WIN_CLAUDE_WORKBENCH_HOME
    && !bootRootPreference && !lstatOrNull(defaults.next) && old && old.isDirectory() && !old.isSymbolicLink();
  if (migrate) roots.push(defaults.legacy, defaults.next);
  const ownership = typeof WorkDataMaintenanceRuntimeHooks.acquireServe === 'function'
    ? await WorkDataMaintenanceRuntimeHooks.acquireServe({base:dataRoot(),roots})
    : await ServerOwnership.acquire(roots); // Refusal must not touch the owner's files.
  // A pending-maintenance refusal must never enter the startup-error writer,
  // including a programmatic caller whose old root hook is already bound.
  try {
    confirmDataRoot(); // 3.2: now that the lock is held, the folder chosen at load time must still be the data.
    if (typeof WorkDataMaintenanceRuntimeHooks.inspectBoot === 'function') await WorkDataMaintenanceRuntimeHooks.inspectBoot({base:await ServerOwnership.canonicalRoot(dataRoot()),ownership});
  } catch (error) {
    if(typeof WorkDataMaintenanceRuntimeHooks.abortUnconfiguredServe==='function')await WorkDataMaintenanceRuntimeHooks.abortUnconfiguredServe({ownership});
    else await ownership.release();
    throw error;
  }
  try {
    if (isDirectServeInvocation() && bootRootPreference) {
      // Preference is effective: the migration gate is closed and migrateLegacyDataRoot is not called.
      DATA_ROOT_MIGRATION = { moved: false, reason: 'boot-root-preference' };
    } else if (isDirectServeInvocation() && !fs.existsSync(path.join(paths.data, '.work-data'))) {
      DATA_ROOT_MIGRATION = migrateLegacyDataRoot();
      if (DATA_ROOT_MIGRATION.moved) {
        // All module-level DurableJsonStore files use callbacks; no store has read yet.
        // Keep the same paths object for every consumer, even if the legacy junction failed.
        const from = paths.data;
        const to = DATA_ROOT_MIGRATION.to;
        for (const key of Object.keys(paths)) paths[key] = path.join(to, path.relative(from, paths[key]));
      }
    }
    const selected = await WorkDataRootHooks.bind(ownership);
    if (typeof WorkDataMaintenanceRuntimeHooks.configureServe === 'function') await WorkDataMaintenanceRuntimeHooks.configureServe({base:dataRoot(),ownership});
    await journalResumeRetirements();
    if (selected.present && typeof MigrationHooks.activateBackupAuthority === 'function') {
      const base = selected.canonicalBase, manifest = WorkDataManifest.create({ base });
      await MigrationHooks.activateBackupAuthority({
        base, ownership, sourceKeys: workDataKeys,
        assertExclusive: owner => owner === ownership && ServerOwnership.owns(owner, base),
        async readActive() {
          const active = await manifest.readActive();
          if (active.proof.raw !== selected.proof.raw || active.root !== selected.root) {
            throw Object.assign(Error('work_data_backup.generation_changed'), { code:'work_data_backup.generation_changed' });
          }
          return active;
        },
      });
    }
    const result = await startServerInner(opts, bindHost, ownership);
    // Kernel-only endpoints are held through every exit-time flush and released by the OS.
    // Portable socket cleanup is last, after the inner startup registered its synchronous flushes.
    if (ownership.portable) process.once('exit', () => { void ownership.release(); });
    return result;
  } catch (error) {
    // The joint host must keep the actual owner alive on native/source uncertainty.
    // Do not enter an extra startup-error writer after that revocation.
    if (typeof WorkDataMaintenanceRuntimeHooks.helperMayStillRun === 'function') {
      let uncertain=true;try{uncertain=WorkDataMaintenanceRuntimeHooks.helperMayStillRun()!==false;}catch{}
      if(uncertain)throw error;
    }
    if (!WorkDataRootHooks.ready()) throw error; // Invalid authority must not trigger a startup error writer.
    const kind = error && START_ERROR_KINDS.includes(error.ruyiStartErrorKind) ? error.ruyiStartErrorKind : 'startup-failed';
    const recoveryHelp = (typeof workDataKeyGuidance === 'function' ? workDataKeyGuidance(error) : '') || (typeof PrivacyCore !== 'undefined' ? PrivacyCore.configHooks.startupGuidance?.(error) : '');
    const message = String(recoveryHelp || (error && error.message) || error || '').slice(0, 800)
      || '如意启动时出错了,没能开起来。';
    await writeStartError(kind, message);
    // Boot may already have started asynchronous writers. Keep ownership until process exit,
    // including a programmatic caller's failed boot; same-process restart is not supported.
    throw error;
  } finally {
    finishBootCliPathProbes();
  }
}

// hunt2-steward ⑤:启动清扫。until-done 驱动器只活在拉起它的那一次 runSessionTurn 里 —— 进程一重启,
// 磁盘上仍写着 autoMode:'until-done' 的账本就再也没人推,线程五态却按它判成 running,永远不落地。
// 与 markInterruptedAgentRuns / markInterruptedInterventions 同一立场:重启 = 上次生命周期结束,不自动续跑
// (那要重新起回合、重新烧 token,得用户点头),而是诚实地降成 supervised,「继续」按钮随之可点。
// 已收工(result.status === 'complete')的账本保留原值:五态先按 complete 判 done,改它只是白写一次盘。
// 成本:只读会话头(正文在 .messages.ndjson 里,不碰),先按子串筛,命中才解析、才整份装载改写。
// 在 listen 之前 await:此刻没有任何回合在跑。改写走 mutateSession(后台读-改-写的唯一原语)。
// 落点:住在启动序列旁边而不是 06e —— 13 引用 06e 会新添一条循环边(06e 在强连通分量里)。
async function resetOrphanedMissionDrivers() {
  let files = [];
  try { files = await fsp.readdir(paths.sessions); } catch { return 0; }
  let reset = 0;
  await mapPool(files, 4, async f => {
    const hit = /^(sess_[A-Za-z0-9_-]+)\.json$/.exec(f);
    if (!hit) return;
    const text = await readSessionHeadText(hit[1]).catch(() => '');   // M3-2c: 解密后再做关键词判定
    if (!/"autoMode"\s*:\s*"until-done"/.test(text)) return;
    const head = safeJsonParse(text, null);
    const hm = head && head.mission;
    if (!hm || hm.autoMode !== 'until-done' || (hm.result && hm.result.status === 'complete')) return;
    const r = await mutateSession(hit[1], session => {
      if (!session.mission || session.mission.autoMode !== 'until-done') return { abort: 'not_armed' };
      session.mission.autoMode = 'supervised';
      session.mission.updatedAt = nowIso();
      return null;
    }, { writer: 'mission_driver_boot_reset' }).catch(() => null);
    if (r && r.ok) reset += 1;
  });
  if (reset) logEvent({ kind: 'mission_driver_boot_reset', sessions: reset });
  return reset;
}

// 安全走查 S13:--host 能绑非回环地址(0.0.0.0 / 局域网 IP / 主机名),而 Host 头是对端自己写的,
// 页面 token 的下发又只看 Host 头 —— 绑出去等于把接口令牌送给局域网上任何人。所以非回环绑定必须【显式再加】
// --allow-remote,否则启动即拒绝并说明原因;放行之后也只是「允许监听」:非本机对端拿不到 token(见 01 的 requestIsLoopback)。
// 返回实际要绑的地址;纯函数(不碰盘、不碰全局),单测直调。
function resolveBindHost(opts) {
  const raw = opts && opts.host;
  const host = typeof raw === 'string' && raw.trim() ? raw.trim() : '127.0.0.1';
  if (isLoopbackBindHost(host)) return host;
  const flag = opts && opts['allow-remote'];
  const allowed = flag === true || (typeof flag === 'string' && !/^(0|false|off|no)$/i.test(flag.trim()));
  if (allowed) return host;
  const error = new Error(`拒绝绑定非回环地址 ${host}:如意只应监听本机(127.0.0.1),页面与接口令牌的保护都以「对端在本机」为前提。`
    + ' 确需让别的机器访问,请显式追加 --allow-remote(并自行用防火墙限制来源;不要用同机反向代理转发 —— 经它进来的请求对端地址是 127.0.0.1,会被当成本机而拿到页面 token;非本机对端拿不到页面 token,须自带头 token)。'
    + ` / Refusing to bind non-loopback address ${host}: Ruyi is a local single-user tool. Pass --allow-remote explicitly if you really need it.`);
  throw error;
}

// 走查 2026-10-08:关服收尾(下面 startServerInner 里的 cleanupMcp)修前只停 MCP / shell / toolbox,activeChildren 里在途的
// Claude / Kimi CLI 回合子进程没人管 —— uncaughtException / SIGTERM 退出之后它们变孤儿,继续把当前回合跑完(改文件、花钱)
// 却再没人收结果。现在逐个走既有的 stopSession(id, 'shutdown'):整棵树交给 killChildTree(发出去就算,不等它)、原生引擎在途的
// fetch 一并 abort、挂起的权限 / 提问 / 计划一并清。全程同步、best-effort:'exit' 事件里只能做同步事,一项抛了不拦后面的。
function stopAllActiveTurnsSync(reason = 'shutdown') {
  let stopped = 0;
  for (const id of [...activeChildren.keys()]) {
    try { if (stopSession(id, reason)) stopped += 1; } catch { /* 收尾绝不抛 */ }
  }
  return stopped;
}

// Keep the original asynchronous warmup order, but its real promises now belong
// to one existing maintenance admission, including every derived background task.
async function warmWorkbenchServices(config){
  const settle=pending=>Promise.resolve(pending).catch(()=>{});
  await Promise.all([
    settle(startScheduler(config)),
    typeof ToolboxHooks.reconcile==='function'?settle(ToolboxHooks.reconcile()):Promise.resolve(),
    settle(ensureDesktopMcpWarm(config).then(()=>Promise.all([
      settle(syncMcpServersToClaude(config)),settle(syncAgentCliMcpManifests(config)),
      settle(getCapabilities(config)),settle(generateMcpConfig().then(file=>{console.log(`MCP config: ${file}`);})),
    ]))),
  ]);
}

// 150 W6: work-data key header boot check (the rewrap CLI host lives in 14-main). Both run only after
// WorkDataRootHooks.bind, so paths.data is the selected generation (or the legacy flat root).
// 'manifest' = active generation is encrypted; 'legacy' = generation-zero root with the config flag on
// (an unreadable config is treated as on: fail closed). Plain roots never refuse here.
async function workDataKeyEncryptionMode() {
  if (!WorkDataRootHooks.ready()) return false;
  if (WorkDataRootHooks.guarded()) return WorkDataRootHooks.mode(false) === true ? 'manifest' : false;
  try { return JSON.parse(await fsp.readFile(paths.config, 'utf8'))?.workDataEncryptionV1 === true ? 'legacy' : false; }
  catch (error) { return error?.code === 'ENOENT' ? false : 'legacy'; }
}
async function assertWorkDataKeyUsableAtBoot() {
  // Boot needs only the classification; the package/vault host lives with the CLI (14), outside the cycle.
  const { refusal, status } = await WorkDataKeyRewrap.create({ keys: workDataKeys, encrypted: workDataKeyEncryptionMode }).inspect();
  if (refusal) throw refusal;
  // Helper slow/unstartable or header not readable this time: not key loss. Boot continues (sealed
  // reads/writes still fail closed on their own and retry); leave a visible diagnostic instead.
  if (status === 'unavailable') {
    console.log('[start] work-data key could not be unlocked right now (work_data_key.unlock_unavailable); encrypted data stays unavailable until Windows data protection answers. Retry later; this is not key loss.');
    try { logEvent({ kind: 'work_data_key_boot_check', status: 'unavailable' }); } catch { /* diagnostics never block boot */ }
  }
}
function workDataRewrapCommandText() {
  const quote = value => '"' + value + '"';
  const launcher = isPkg() ? quote(process.execPath) : quote(process.execPath) + ' ' + quote(__filename);
  return `${launcher} ${WorkDataKeyRewrap.COMMAND} --package "<完整恢复包文件>"`;
}
// Plain-language guidance for the work-data key refusals and the rewrap CLI. Codes only; it never
// echoes a password, master or package content. '' means "not ours" (callers fall back).
function workDataKeyGuidance(error) {
  const code = String(error?.code || '');
  const steps = () => `处理方法：关闭如意，用之前导出的「完整恢复包」和它的导出口令重新包裹密钥，在命令提示符运行：${workDataRewrapCommandText()}`
    + '。按提示输入口令（只从键盘、管道或 --password-file 指定的文件读取，不要写在命令行里）。命令先核对恢复包确属这个数据目录，不符就拒绝且不改任何文件，中途失败会原样回滚；完成后照常启动如意。'
    + (process.env.RUYI_HOME ? '运行时保持同样的 RUYI_HOME 设置。' : '')
    + '请保留原数据目录，不要删除密钥文件或改用新目录；用过的口令文件请在完成后删除。'
    + ` / Rewrap the key with your full recovery package: ${WorkDataKeyRewrap.COMMAND} --package <file> (password from stdin or --password-file, never argv).`;
  const untouched = '没有改动任何文件。';
  const rolled = error?.rolledBack === true ? '已回滚，密钥头、凭据库与机器人凭据恢复为原来的字节。' : untouched;
  const table = {
    'work_data_key.rewrap_required': () => `工作数据密钥在当前 Windows 账户下解不开（${code}），常见于重装系统、换电脑或管理员重置了密码；加密数据仍在。` + steps(),
    'work_data_key.header_damaged': () => `工作数据密钥头文件损坏或读不出（${code}）；加密数据仍在。` + steps(),
    'work_data_key.header_missing': () => `加密的工作数据缺少密钥头文件（${code}）；加密数据仍在。` + steps(),
    'work_data_key.unlock_unavailable': () => `暂时无法调用 Windows 数据保护解开工作数据密钥（${code}）。这通常是系统繁忙或 PowerShell 被策略禁用，并不代表密钥丢失；请稍后再试，反复出现时请检查 PowerShell 是否可用。不需要重新包裹密钥。`,
    'work_data_key.rewrap_unsupported': () => `重新包裹工作数据密钥只能在 Windows 上进行（${code}）。` + untouched,
    'work_data_key.rewrap_usage': () => `用法：${WorkDataKeyRewrap.COMMAND} --package <完整恢复包文件> [--password-file <口令文件>]（${code}）。` + untouched,
    'work_data_key.rewrap_password_argv_forbidden': () => `不接受在命令行参数里写口令（${code}）：请按提示输入，或用 --password-file 指定只含口令的文件。` + untouched,
    'work_data_key.rewrap_password_unreadable': () => `没有读到口令（${code}）：请按提示输入，或用 --password-file 指定只含口令的文件。` + untouched,
    'work_data_key.rewrap_package_unreadable': () => `读不出指定的恢复包文件（${code}）。请确认路径正确、文件完整。` + untouched,
    'work_data_key.rewrap_package_mismatch': () => `这个恢复包不属于当前数据目录：包里没有能解开现有加密数据的工作数据密钥（${code}）。` + untouched + '请换用从这个数据目录导出的完整恢复包。',
    'work_data_key.rewrap_credential_mismatch': () => `本地凭据库也需要重新包裹，但这个恢复包里没有与它对应的凭据库密钥（${code}）。` + untouched + '请换用从这个数据目录导出的完整恢复包。',
    'work_data_key.rewrap_target_unknown': () => `找不到可核对的加密数据或密钥头，无法确认恢复包与当前数据目录的对应关系（${code}）。` + untouched,
    'work_data_key.rewrap_target_invalid': () => `密钥头或凭据库不是普通文件，无法安全替换（${code}）。` + untouched,
    'work_data_key.rewrap_root_busy': () => `这个数据目录正被如意或另一个重新包裹命令占用（${code}）。请先完全关闭如意（包括托盘与桌面窗口），等另一个命令结束后再运行。` + untouched,
    'work_data_key.rewrap_changed': () => `核对期间密钥头或凭据库被改动（${code}）。请确认如意已关闭后再运行一次。` + untouched,
    'work_data_key.rewrap_verify_failed': () => `新密钥写入后核对失败（${code}）。` + rolled,
    'work_data_key.rewrap_test_fault': () => `测试注入的失败（${code}）。` + rolled,
    'work_data_key.rewrap_rollback_failed': () => `新密钥核对失败，且没能确认原文件已恢复（${code}）。请不要启动如意或删除数据目录，保留恢复包，再运行一次本命令。`,
    'work_data_recovery.authentication': () => `恢复包口令不对，或恢复包文件已损坏（${code}）。` + untouched
      + (error?.passwordTrailingSpace === true ? '读到的口令末尾带空格或制表符（例如 echo 口令 | 命令 会多出一个空格）；口令原样使用、不会自动去掉，若导出时没有这个空格，请去掉后重试。' : ''),
    'work_data_recovery.password_invalid': () => `口令格式不对：恢复包口令至少 12 个字符（${code}）。` + untouched,
    'work_data_recovery.busy': () => `正在核对另一个恢复包，请稍后再试（${code}）。` + untouched,
  };
  if (table[code]) return table[code]();
  if (/^work_data_recovery\./.test(code)) return `这个文件不是有效的完整恢复包（${code}）。` + untouched;
  if (code === 'credential_vault.unlock_failed' && WorkDataRootHooks.ready() && WorkDataRootHooks.guarded() && WorkDataRootHooks.mode(false) === true) {
    return `本地凭据库无法在当前 Windows 账户下解锁（${code}）。若是重装系统、换电脑或重置密码导致，可以用工作数据「完整恢复包」把凭据库与工作数据密钥一并重新包裹：${workDataRewrapCommandText()}。没有完整恢复包时：`
      + (PrivacyCore.configHooks.startupGuidance?.(error) || '');
  }
  return '';
}

// When this process began, as Windows says it: only a PowerShell tells, and only a later start or the motion program asks for it.
// So it is added to runtime.json once the server answers, and as nobody waits it may take a minute on a busy computer. Dying in
// between is no loss: a record of this version without it is let through by its version (01g checkLegacyRuntime). A record that is
// no longer ours is left alone.
async function noteProcessStart(file, record) {
  try {
    const processStartFileTime = await ServerOwnership.windowsProcessStart(process.pid, 60000);
    if (!processStartFileTime) return;
    const now = safeJsonParse(await fsp.readFile(file, 'utf8'));
    if (now?.pid === record.pid && now.token === record.token) await atomicWriteJson(file, { ...record, processStartFileTime }, { mode: 0o600 });
  } catch { /* the record stays as it is */ }
}

async function startServerInner(opts, bindHost = resolveBindHost(opts), maintenanceOwnership) {
  beginBootCliPathProbes();
  try {
    await ensureDirs();
  } catch (error) {
    // 数据目录建不出来/写不进去(磁盘满、权限、被安全软件锁)。标类型后原样上抛,由 startServer 落盘。
    if (error && !error.ruyiStartErrorKind) error.ruyiStartErrorKind = 'data-dir-unwritable';
    throw error;
  }
  // Resolve any interrupted original-object skill capsule before boot consumers or listen.
  if (typeof MigrationHooks.recover === 'function') await MigrationHooks.recover();
  // 118c: 上一次启动失败的人话记录 -- 读出来挂进 START_NOTICE 并把文件删掉(一次性提示,不反复骚扰)。
  // 【必须在 listen 之前做】:listen 之后到 RUNTIME.port/host/token 赋值之间【不许有任何 await】。
  // 服务一旦开始监听,健康探针立刻就能通,而握手常量还没写好 -- 那段窗口里进来的请求会看到空 token,
  // 桥接子进程的回调、能力探测因此偶发失败。这是本刀第一版真实踩到的坑(capabilities e2e 稳定复现)。
  START_NOTICE.lastError = await consumeStartError();
  if (START_NOTICE.lastError) console.log(`[start] previous launch failed (${START_NOTICE.lastError.kind}): ${START_NOTICE.lastError.message}`);
  // 3.2:数据搬到一半、登记的磁盘没接上,也用同一条提示说(没有失败记录时才说)。
  else if ((START_NOTICE.lastError = DataBackupHooks.startNotice?.() || null)) console.log(`[start] ${START_NOTICE.lastError.message}`);
  START_NOTICE.formerBots = await formerBots();
  // 3.0 数据目录改名(00-boot migrateLegacyDataRoot):搬了、或该搬没搬成,都在启动行与日志里留一笔。
  if (DATA_ROOT_MIGRATION && (DATA_ROOT_MIGRATION.moved || !['next-exists', 'no-legacy', 'env', 'boot-root-preference'].includes(DATA_ROOT_MIGRATION.reason))) {
    console.log(`[start] data dir ${DATA_ROOT_MIGRATION.moved ? `migrated ${DATA_ROOT_MIGRATION.from} -> ${DATA_ROOT_MIGRATION.to}${DATA_ROOT_MIGRATION.junction ? ' (old path kept as a junction)' : ''}` : `migration skipped (${DATA_ROOT_MIGRATION.reason}); still using ${paths.data}`}`);
    try { logEvent({ kind: 'data_root_migration', ...DATA_ROOT_MIGRATION }); } catch { /* 日志绝不阻断启动 */ }
  }
  // 150 W6: an encrypted root whose key header cannot be unlocked (reinstall, new machine, password
  // reset) or is damaged/missing refuses here with a stable code and rewrap guidance, before any
  // boot consumer reads or rewrites sealed data. A helper timeout is a distinct, retryable code.
  await assertWorkDataKeyUsableAtBoot();
  let config = await readConfig(); // Surface credential failures before scanning session history.
  await markInterruptedAgentRuns();
  await markInterruptedInterventions(); // 第71波:重启终态化 pending Intervention(与 markInterruptedAgentRuns 对称,不重挂)
  await resetOrphanedMissionDrivers().catch(() => 0); // hunt2-steward ⑤:重启后没有驱动器了,until-done 账本降成 supervised(见 resetOrphanedMissionDrivers 头注)
  void scheduleAgentWakesAtBoot(); // 后台代理信封已落账、唤醒没起成就重启了 → 补排(10;异步不 await,按 mtime 预筛账本,启动不等它;防抖到点时服务早已在监听)
  // Wave 80: start warming after crash/intervention reconciliation and overlap it with configuration sync
  // plus the default classic-shell hydration. It never delays listen; the empty-directory guard keeps later
  // external-import discovery authoritative.
  // Nor does it wait for the command line programs: the first reading of the column on the left joins this one.
  void runWithProvisionalCliPaths(() => warmPretenderProjectionIndex()).catch(() => {});
  // 第29波(§29b): boot 自动恢复分级(opt-in,默认 false=零行为变化)。放在诚实标死【之后】、fire-and-forget:
  // 恢复失败/慢盘绝不阻塞 boot;真正的续跑在 runAgentWorkflow 内自走调度环。
  void waitForBootCliPathProbes().then(() => autoResumeInterruptedRuns()).catch(() => {}).then(() => SubWorkspaceHooks.sweep()).catch(() => {});
  // PF2 fix: a hard crash (SIGKILL / power loss, where no exit handler ran to flush) can leave sessions/index.json
  // stale while its id-set still MATCHES the session files on disk — listSessions' fast path would then trust that
  // stale index FOREVER (renames / pins / messageCounts / summaries never re-surface until some OTHER session is
  // added or removed). Invalidate once at boot so the first listSessions rebuilds from the authoritative session
  // files. One full scan, boot-only (the pre-PF2 behavior); every read after that uses the incremental index.
  await invalidateSessionIndex();
  LAUNCH_MODE = isPkg() ? 'exe' : 'node';
  // v2 工作台记忆接管 ACC Memory：启动期一次性、幂等导入。失败只记审计且保留 ACC memory 工具，
  // 不阻断工作台；成功标记会让后续生成/桥接的 ACC 进程隐藏旧工具面。
  const accMemoryMigration = await migrateLegacyAccMemory().catch(e => ({ ok: false, error: (e && e.message) || String(e) }));
  if (!accMemoryMigration.ok) logEvent({ kind: 'acc_memory_import_failed', error: accMemoryMigration.error || 'unknown error' });
  // v1.4.3: sync settings, agent roles, and MCP servers to Claude CLI's own config on startup
  await syncClaudeCliSettings(config);
  await syncAgentRolesToClaude(config.defaultWorkspace || os.homedir(), config);
  // 122-§2.5:syncMcpServersToClaude／syncMcpServersToKimi／getCapabilities 三处 fire-and-forget
  // 与 MCP 配置预热【整体挪到 listen 之后】(见下方 setImmediate 段)。
  // 病根:它们虽然是 fire-and-forget,函数体在【第一个 await 之前】仍是同步跑的 ——
  // syncMcpServersToClaude 的同步前缀是 resolveExternalMcpServers → detectDesktopMcp → pickPython,
  // 三个候选各一发 spawnSync。本机实测(全新 HOME、TEMP 指向全新目录,即磁盘缓存冷):
  // python 那一发 1983 ms,整个 boot 到 listen 3.2-3.3 s,其中这一发就占了三分之二。
  // 磁盘缓存(eb93c02)只救第二个进程,第一个进程冷启动照样要付。
  // 把本机 Claude Code 注册的 MCP(~/.claude.json mcpServers)自动映射进 Ruyi(逆向于上面的 sync)。
  // 它只读 ~/.claude.json、写回配置,不碰探针,故留在 listen 之前(config 要在 listen 后的段里用最新引用)。
  // 122-§2.5 顺序变化:sync 挪后之后,本次 boot 的 import 反而排在 sync 之前 —— 原注释里
  // "在 syncMcpServersToClaude 之后跑" 的收益(拿到 Claude 最新全量)本就被那条注释自己标为可接受的竞态
  // ("最坏下次 boot 补齐");而 §2.6 之后从 Claude 导进来的条目一律带 origin:'claude-code' 且不再同步回去,
  // 这个先后已经不改变任何结果。
  // 失败仅审计不阻断 boot;返回的 config 是写回后的最新引用,避免后续 generateMcpConfig 用陈旧 config。
  {
    const imp = await autoImportClaudeCodeMcp(config).catch(() => null);
    if (imp && imp.config) config = imp.config;
    if (imp && imp.added) console.log(`Auto-imported ${imp.added} MCP server(s) from ${(imp.bySource || []).map(r => r.origin).join('/') || 'Claude Code'}: ${(imp.ids || []).join(', ')}`);
  }
  // W2 迁移中心:① 本包登记进安装登记表(老版本识别的账,所有包共用一个数据根,只能记在这里);
  // ② 本机其它 Agent CLI 的全局指令文件同步成工作台核心记忆(只读几个小文件 + 哈希比对,幂等)。
  // 都是旁路:失败只吞,不挡启动。
  await recordInstallLaunch(LAUNCH_MODE);
  if (config.importAgentInstructions !== false) await syncAgentInstructionImports({ auto: true }).catch(() => null);
  // v1.9 数据管家: boot sweep(fire-and-forget —— 慢盘/清理失败绝不阻塞 boot;结果落审计账 storage_sweep)。
  void storageSweep(config.storagePolicy).catch(() => {});
  void sweepStaleScriptFiles().catch(() => {});   // 走查 W1·F10:script_run 遗留的脚本明文(强杀 / 杀毒占着没删成的)按龄清掉
  const requestedPort = Number(opts.port || process.env.PORT || DEFAULT_PORT);
  const host = bindHost;
  if (!isLoopbackBindHost(host)) console.log(`[warn] --allow-remote:正在监听非回环地址 ${host}。非本机对端拿不到页面 token(须自带头 token);请用防火墙限制来源,不要用同机反向代理转发(转发来的请求会被当成本机)。`);
  const server = http.createServer(async (req, res) => {
    const reqT0 = Date.now(); // 第40波:请求耗时插桩(res finish 时入账,/health 不计 —— 高频探针会淹没真分布)
    res.on('finish', () => { try { const u0 = new URL(req.url, 'http://x'); if (u0.pathname !== '/health') recordRequestMetric(req.method, u0.pathname, Date.now() - reqT0); } catch { /* 观测不阻断 */ } });
    // 防嵌入(点击劫持):任何响应都不许被别的页面放进 iframe。工作台页面从不被框:桌面壳 WebView2 是顶层导航,
    // 文件预览里的 HTML 产物是 sandbox + srcdoc(about:srcdoc,不受这两个头约束)。两个头都发:X-Frame-Options 给老内核,
    // frame-ancestors 给现代内核(与 index.html 里 meta 的 CSP 是叠加关系,互不替代 —— meta 里的 frame-ancestors 本来就不生效)。
    // 先 setHeader 再让各路由的 writeHead 合并:路由自己写了同名头则以路由为准。
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    // 安全走查 S6:禁止浏览器按内容嗅探 MIME(把 text/plain 的回包当 HTML/脚本执行)。静态资源的 content-type 由
    // contentTypeFor 给全(html/css/js/json/图片),/api 一律 application/json,SSE 是 text/event-stream,不会被它误伤。
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      // 第33波:顶层 host 门(DNS-rebinding 防御覆盖全 GET 面 + 静态 /,治第29波 backlog #0)。hostAllowed 之前
      // 只在 originOk(mutating 块)内调用,GET 与 serveStatic 跳过 -> index.html 的 token 可被 rebinding 页读走。
      // 此处一律拦非 loopback Host;所有合法调用方(e2e/MCP 子/CLI/浏览器)连 127.0.0.1:PORT,Host 已是 loopback。
      if (!hostAllowed(req)) return send(res, json({ ok: false, error: 'host not allowed' }, 403));
      const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      // Liveness + restart proof: version alone can't prove a restart, so echo the per-process overlay id.
      if (u.pathname === '/health') {
        return send(res, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'x-workbench-version': VERSION, 'x-overlay-id': OVERLAY_ID },
          body: JSON.stringify({ ok: true, app: APP_NAME, version: VERSION, overlayId: OVERLAY_ID, launchMode: LAUNCH_MODE, uptimeSec: Math.round(process.uptime()) }) });
      }
      if (u.pathname.startsWith('/api/')) return await serveApi(req, res, u.pathname);
      return send(res, await serveStatic(u.pathname, req));
    } catch (err) {
      // 128f-①(用户首启走查第二句「查看日志诊断似乎显示不出具体原因」):漏到这里的异常修前只回一个 500,日志里
      // 一个字没有 ——「在如意里看日志」看不到它。现在记一条 http_unhandled:方法、路径(不带查询串)、状态、错误名、
      // 消息(截断)、栈前 6 帧。SyntaxError 只留引号前那半句:Node 的 JSON.parse 会把请求体原文引进消息里,
      // 那里面可能有密钥(比如一发写坏了的配置保存)。help-menu.e2e ⑤b 钉。
      try {
        const name = String((err && err.name) || 'Error');
        let message = String((err && err.message) || err || '');
        if (name === 'SyntaxError') message = message.split(/["']/)[0].replace(/[\s,]+$/, '') + ' (content not logged)';
        logEvent({ kind: 'http_unhandled', method: req.method, path: String(req.url || '').split('?')[0].slice(0, 200),
          status: (err && err.statusCode) || 500, name, message: message.slice(0, 500),
          stack: String((err && err.stack) || '').split('\n').slice(1, 7).map(s => s.trim()) });
      } catch { /* 日志是旁路,不许挡住回包 */ }
      return sendError(res, err);
    }
  });
  // 118c: 实际监听端口可能不是请求的那个(原端口被别的程序占着时自动往后找)。下面的 runtime.json、
  // 控制台 URL 与 --open 全部用【实际】端口,前端顶部条另有 START_NOTICE.portFallback 说明改用了谁。
  const port = await listenForWorkbenchServe(server, requestedPort, host, config, opts);
  finishBootCliPathProbes(); // No await before the runtime token handshake below.
  const url = `http://${host}:${port}/`;
  // Port+token handshake file for the permission-bridge MCP child; also useful for tooling.
  const runtimeToken = crypto.randomBytes(16).toString('hex');
  RUNTIME.port = port; RUNTIME.host = host; RUNTIME.token = runtimeToken;
  const runtimeFile = path.join(dataRoot(), 'runtime.json');
  const runtimeRecord = { port, host, pid: process.pid, token: runtimeToken, overlayId: OVERLAY_ID, version: VERSION, launchMode: LAUNCH_MODE, startedAt: nowIso() };
  await atomicWriteJson(runtimeFile, runtimeRecord, { mode: 0o600 }).catch(() => {});   // 安全走查 S11:里面是接口令牌,只给属主读写(POSIX;Windows 靠用户目录 ACL)
  if (maintenanceOwnership && typeof WorkDataMaintenanceRuntimeHooks.captureServe === 'function') await WorkDataMaintenanceRuntimeHooks.captureServe({base:await ServerOwnership.canonicalRoot(dataRoot()),ownership:maintenanceOwnership,server,listener:{host,port}});
  if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.capture)DesktopLifetimeHooks.capture({server,listener:{host,port}});
  if (typeof PrivacyCore.configHooks.consumerListen === 'function') await PrivacyCore.configHooks.consumerListen();
  console.log(`${APP_NAME} ${VERSION}  (launch: ${LAUNCH_MODE}, overlay ${OVERLAY_ID})`);
  console.log(`UI: ${url}`);
  console.log(`Data: ${paths.data}`);
  console.log(`Server source: ${externalServerJs() || '(baked exe)'}`);
  // /health and the token handshake are live already. Boot consumers must now use
  // the real discovered CLI paths, including verified shim-to-exe upgrades.
  void noteProcessStart(runtimeFile, runtimeRecord);
  config = await readConfig();
  // Fixed public warm input is encoded by the resident transport itself. No
  // user query/cache is involved, and HTTP/UI readiness does not await loading.
  if (typeof SemanticRuntimeHooks.prewarm === 'function') setImmediate(() => { void SemanticRuntimeHooks.prewarm().then(result => { if (result?.available) MemorySemanticHooks.prewarmGlobal?.(); }).catch(() => {}); });
  logEvent({ kind: 'server_start', port, launchMode: LAUNCH_MODE, version: VERSION });
  // 122-§2.5:启动探针一律排在 listen 之后的 setImmediate 里(挪家详情见上面 autoImport 前那段注释)。
  //   · syncMcpServersToClaude / syncMcpServersToKimi:同步前缀 resolveExternalMcpServers → detectDesktopMcp
  //     → pickPython(三候选各一发 spawnSync,冷缓存实测 ~2 s);
  //   · getCapabilities:能力矩阵预热(网络锚点 + 桌面 MCP + 二进制探测,首次可达 10s+);
  //   · generateMcpConfig:同一份桌面探测的预热,顺带把生成的配置路径打到控制台(原来就在 listen 之后,
  //     一并收进本段,让「boot 之后还要做什么」只有这一处)。
  // 为什么是 setImmediate + 一小段起跑延迟,而不是紧跟 listen 直接调:
  //   detectDesktopMcp → pickPython 是【同步】spawnSync(本刀不改它的签名,已登记),它跑起来会把事件循环
  //   整个占住 —— 只 setImmediate 的话,check 阶段一进去就阻塞 2 s,此刻还没被解析完的 /health 仍要等到
  //   探针结束才答(实测:只 setImmediate,/health 仍 3.1 s)。故再推迟 BOOT_PROBE_WARMUP_MS,把「listen 之后
  //   最初那一两个请求(/health、首屏 GET /)」让出去。
  //   【39 号文之后】上面这段「探针开跑之后那 2 s 里到达的请求照样要等」已经不成立:预热改走
  //   ensureDesktopMcpWarm()(execFile 异步),整段不再占事件循环;起跑延迟保留,理由从「别阻塞」
  //   变成「首屏那一两个请求优先」。下面这条历史记录留着,是为了说明这段延迟当初为什么长这样。
  //   【诚实标注·旧】这只解决「起跑那一刻」:探针开跑之后那 2 s 里到达的请求照样要等。要彻底,得把
  //   detectDesktopMcp/pickPython 改成 async spawn —— 36 号文 §2.5 已把它登记为本刀不做的后续项。
  // /api/status 里 generateMcpConfig/detectDesktopMcp 也仍是同步路径 —— 首个请求最多付一次探针,这是接受的。
  const BOOT_PROBE_WARMUP_MS = 500;
  setTimeout(() => setImmediate(() => {
    const work=()=>warmWorkbenchServices(config);
    if(typeof WorkDataMaintenanceHooks.fresh==='function'){
      if(!WorkDataMaintenanceHooks.accepting()){WorkDataMaintenanceHooks.deferBootWarmup(work);return;}
      void WorkDataMaintenanceHooks.fresh('boot-warmup',work).catch(()=>{});
    }else void work().catch(()=>{});
  }), BOOT_PROBE_WARMUP_MS).unref();
  // 155 号文 BS-03:清理以前的启动留在系统临时目录里的上传文件夹。只碰临时目录、只清带自己标记且原进程已退出的
  // (判据见 13au sweepAbandoned),不挡启动,失败了下次再来。
  setTimeout(() => { void Promise.resolve(WorkDataMaintenanceRuntimeHooks.sweepServeUploads?.()).catch(() => {}); }, 3000).unref();
  // v0.7d: reap any bridged desktop/external MCP children on shutdown so they aren't orphaned.
  let cleanedUp = false;
  // 第116波116b: 关服收尾一并停掉管家收件箱轮询(clearInterval + 代际自增,在途 tick 尽快退出)。
  // 同样经 StewardHooks 调用,不直接引用 13g(禁止前向边);开关关时该钩子从未起过 timer,调用是无操作。
  // 第123波 M1:关服收尾一并停掉调度器 tick(clearInterval + 代际自增,在途 tick 尽快退出)——
  // 与上面那条管家收件箱同款。直调(前向边 13 → 13s 已登记);开关关时它从未起过 timer,调用是无操作。
  // 走查 2026-10-08:在途的 Agent CLI 回合子进程一并收掉(stopAllActiveTurnsSync,见其头注),修前它们在这条路上变孤儿。
  const cleanupMcp = () => { if (cleanedUp) return; cleanedUp = true; try { PrivacyLocalDriveProbe.stopSync(); } catch { /* ignore */ } try { if (typeof StewardHooks.stopInbox === 'function') StewardHooks.stopInbox(); } catch { /* ignore */ } try { stopScheduler(); } catch { /* ignore */ } try { stopAllActiveTurnsSync('shutdown'); } catch { /* ignore */ } try { killAllMcpClients(); } catch { /* ignore */ } try { killAllShellSessions(); } catch { /* ignore */ } try { if (typeof ToolboxHooks.stopAllSync === 'function') ToolboxHooks.stopAllSync(); } catch { /* ignore */ } };
  let semanticShutdown = null;
  const shutdownSemanticRuntime = () => { if (!semanticShutdown) semanticShutdown = Promise.resolve().then(() => SemanticRuntimeHooks.shutdown?.()); return semanticShutdown; };
  // 语义引擎的退出确认不了(抛错、没观察到、一直不回)也要在限时内退。修前只设退出码就返回,还连着的页面会让进程永远不退、
  // 继续占着数据目录,下一次启动被拒。它的子进程在我们退出后读到 stdin 断开会自己收尾。
  const SHUTDOWN_CONFIRM_MS = 10000;
  const exitAfterCleanup = async code => {
    ServerOwnership.announceClosing(); cleanupMcp(); server.close();
    const limit = new Promise(resolve => setTimeout(resolve, SHUTDOWN_CONFIRM_MS, false));
    const observed = shutdownSemanticRuntime().then(result => !result || (result.cleanupStatus === 'observed' && result.workerExited === true), () => false);
    process.exit(await Promise.race([observed, limit]) ? code : 1);
  };
  // PF2 fix: flush the pending session-index batch synchronously on the way out. 'exit' runs for a normal exit,
  // for the SIGINT/SIGTERM handlers below (they call process.exit), and for the uncaughtException handler — so a
  // single registration here covers every graceful termination path.
  // 128f-⑥:用量账本还没轮到的那几行也在这里同步补写(Brief §4.2 第 5 条「账本即发即忘」)。
  process.on('exit', () => { try { flushSessionIndexSync(); } catch { /* ignore */ } try { flushUsageLedgerSync(); } catch { /* ignore */ } cleanupMcp(); });
  server.once('close', () => { void shutdownSemanticRuntime().catch(() => {}); });
  process.once('SIGINT', () => { void exitAfterCleanup(0); });
  process.once('SIGTERM', () => { void exitAfterCleanup(0); });
  // v1.4.6-S5: top-level crash safety net (serve mode only — registered here, not at module load, so a
  // require()'d unit test keeps Node's default handling). Before this, an uncaught exception left no journal
  // trace and an unhandled rejection could die silently. Policy: a stray REJECTION is logged and the process
  // CONTINUES (one orphaned promise must not kill a live turn); an uncaught EXCEPTION is logged, then we run
  // the existing MCP/shell cleanup and exit(1) — a process in an unknown state is not safe to keep serving.
  // No auto-restart loop (a supervisor / the user restarts) — avoids a crash-loop that hammers the machine.
  process.on('unhandledRejection', (reason) => {
    try { logEvent({ kind: 'unhandled_rejection', error: (reason && reason.stack) || (reason && reason.message) || String(reason) }); } catch { /* logging must never re-throw */ }
    try { console.error('unhandledRejection:', (reason && reason.stack) || reason); } catch { /* ignore */ }
  });
  process.on('uncaughtException', (err) => {
    try { logEvent({ kind: 'uncaught_exception', error: (err && err.stack) || (err && err.message) || String(err) }); } catch { /* logging must never re-throw */ }
    try { console.error('uncaughtException (exiting):', (err && err.stack) || err); } catch { /* ignore */ }
    void exitAfterCleanup(1);
  });
  if (opts.open) {
    // cmd.exe 起不来(被策略拦)时只提示手动打开,不让上面的 uncaughtException 兜底把刚起来的服务带走。
    spawnDetachedChecked('cmd.exe', ['/c', 'start', '', url], { detached: true, windowsHide: true, stdio: 'ignore' })
      .then(started => { if (!started.ok) { try { console.error(`--open: 无法自动打开浏览器(${started.error}),请手动访问 ${url}`); } catch { /* ignore */ } } });
  }
}

// 第44波(模型列表 API 化,44e 修订):显示预设只剩「默认(CLI 配置)」——版本化型号(如 claude-opus-4-8)与 CLI
// 内建别名(opus/sonnet/haiku)都【不进列表】;真实清单 = 代理 /v1/models 发现缓存(getProxyModelsCache)
// + 用户自定义(extraModels/knownModels)。别名集合仍保留作引擎归属判定(CLAUDE_ALIAS_IDS,见下)。
const MODEL_PRESETS = [
  { id: '', label: '默认 (CLI 配置)' },
];

// 第44波: 代理模型列表 sidecar 缓存(<dataRoot>/proxy-models-cache.json)。发现成功即落盘,供离线启动时的列表
// 兜底 + buildModelHint 的 Claude 组。【不】写进 config.json:GET /api/models 是读路径,把缓存合并进 config 再
// writeConfig 会让陈旧全量快照与用户的 POST /api/config 竞态互踩(25.1 对抗轮教训);sidecar 独占写点、零竞态。
const PROXY_MODELS_CACHE_PATH = () => path.join(paths.data, 'proxy-models-cache.json');
let proxyModelsCacheMemo = null;
let proxyModelsCacheMemoState = null;
const proxyModelsCacheChains = new Map();
function proxyModelsCacheFailure(error) {
  if (String(error?.code || '').startsWith('work_data')) return error;
  return Object.assign(new Error('work_data_store.storage_unavailable'), { code: 'work_data_store.storage_unavailable', apiCode: 'work_data_store.storage_unavailable', statusCode: 503 });
}
function proxyModelsCacheStore(onSealed) {
  return WorkDataStore.createText({
    file: PROXY_MODELS_CACHE_PATH, purpose: 'cache', schema: 1, scopeId: 'global', recordId: 'proxy-models-cache',
    chunked: true, maxPlaintextBytes: 256 * 1024 * 1024,
    keys: { snapshot: () => WorkDataStore.acquireSnapshot(WorkDataStore.requireKeys()), unlock: () => WorkDataStore.requireKeys().unlock(), instance: () => WorkDataStore.requireKeys().instance() },
    enabled: async () => (await readConfig()).workDataEncryptionV1 === true,
    writeJson: atomicWriteJson,
    validateSealedText: text => {
      const value = JSON.parse(text);
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['at', 'models'].includes(key))
        || typeof value.at !== 'string' || !Array.isArray(value.models) || value.models.length > 50
        || value.models.some(model => !model || typeof model !== 'object' || Array.isArray(model)
          || Object.keys(model).some(key => !['id', 'label'].includes(key)) || typeof model.id !== 'string' || !model.id
          || typeof model.label !== 'string')) return false;
      if (onSealed) onSealed();
      return true;
    },
  });
}
async function readProxyModelsCache() {
  let enabled, authority = 'off';
  try {
    try { enabled = (await readConfig()).workDataEncryptionV1 === true; } catch (error) { throw proxyModelsCacheFailure(error); }
    // Plain memo can survive enabling, but never bypass current key/instance authority once ON.
    if (enabled) {
      const credential = await WorkDataStore.acquireSnapshot();
      try { authority = 'on:' + credential.instanceId + ':' + crypto.createHash('sha256').update(credential.key).digest('hex'); }
      finally { await credential.release(); }
    }
    const file = PROXY_MODELS_CACHE_PATH();
    const stat = await fsp.stat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    const signature = file + ':' + (stat ? [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':') : 'absent');
    // Sealed data is deliberately reauthenticated on every use. Its plaintext is never served from
    // a warm process memo, even if filesystem timestamps and the previously-unlocked key match.
    if (proxyModelsCacheMemo && proxyModelsCacheMemoState && !proxyModelsCacheMemoState.sealed
      && proxyModelsCacheMemoState.signature === signature && proxyModelsCacheMemoState.authority === authority) return proxyModelsCacheMemo;
    let sealed = false, value = { at: '', models: [] };
    if (stat) {
      let raw;
      try { raw = await proxyModelsCacheStore(() => { sealed = true; }).read(); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (raw !== undefined) {
        let parsed;
        try { parsed = JSON.parse(raw); } catch { /* Legacy malformed cache remains a miss. */ }
        if (parsed && Array.isArray(parsed.models)) value = { at: String(parsed.at || ''),
          models: parsed.models.filter(model => model && model.id).map(model => ({ id: String(model.id), label: String(model.label || model.id) })).slice(0, 50) };
      }
    }
    proxyModelsCacheMemo = value; proxyModelsCacheMemoState = { signature, authority, sealed };
    return value;
  } catch (error) {
    proxyModelsCacheMemo = null; proxyModelsCacheMemoState = null;
    if (String(error?.code || '').startsWith('work_data')) throw error;
    return { at: '', models: [] }; // Ordinary cache I/O remains a derived-data miss.
  }
}
async function getProxyModelsCache() {
  return runKeyedChain(proxyModelsCacheChains, 'cache', readProxyModelsCache);
}
ProxyModelHooks.read = getProxyModelsCache;
// Normalize/dedupe/cap 50, retain the original pretty bytes and avoid unchanged-content writes.
async function setProxyModelsCache(models) {
  return runKeyedChain(proxyModelsCacheChains, 'cache', async () => {
    const seen = new Map();
    for (const model of (Array.isArray(models) ? models : [])) {
      const id = String((model && model.id) || '').trim();
      if (id && !seen.has(id)) seen.set(id, { id, label: String((model && model.label) || id) });
      if (seen.size >= 50) break;
    }
    const next = { at: new Date().toISOString(), models: [...seen.values()] };
    const prev = await readProxyModelsCache();
    if (JSON.stringify(prev.models) === JSON.stringify(next.models)) return;
    // Publish no uncommitted memo. A failed encrypted write cannot turn the old ledger into an
    // empty in-memory fallback and an ordinary OFF disk failure remains best effort.
    proxyModelsCacheMemo = null; proxyModelsCacheMemoState = null;
    try { await proxyModelsCacheStore().write(JSON.stringify(next, null, 2)); }
    catch (error) { if (String(error?.code || '').startsWith('work_data')) throw error; }
  });
}

// Offline list = 默认+别名预设 ∪ 代理发现缓存 ∪ manual (extraModels: "id" or "id|Label") ∪ remembered (knownModels)
// ∪ the current custom model. Deduped by id; the empty '默认' entry stays first. No network.
async function offlineModelList(config, proxyCache) {
  const seen = new Map();
  const add = (id, label) => { const k = String(id ?? ''); if (!seen.has(k)) seen.set(k, { id: k, label: label || (k || '默认 (CLI 配置)') }); };
  for (const m of MODEL_PRESETS) add(m.id, m.label);
  for (const m of (proxyCache || await getProxyModelsCache()).models) add(m.id, m.label); // 第44波: API 发现的版本化型号由此进列表
  for (const raw of (config.extraModels || [])) { const [id, label] = String(raw).split('|'); if (id && id.trim()) add(id.trim(), (label || '').trim() || undefined); }
  for (const id of (config.knownModels || [])) if (id) add(id);
  if (config.model && !seen.has(String(config.model))) add(config.model, config.model + ' (自定义)');
  return [...seen.values()];
}

// Kimi's `--model` values are aliases from `kimi provider list --json` (for example
// `kimi-code/k3-256k`), not the bare backend model ids historically remembered by the Claude adapter.
// The no-discovery form is intentionally tiny so Claude knownModels never leak into the Kimi picker.
function kimiModelList(config, discovered) {
  const seen = new Map([['', { id: '', label: '默认 (Kimi 配置)' }]]);
  const add = (id, label, contextLength) => {
    const key = String(id || '').trim();
    if (!key || seen.has(key)) return;
    const item = { id: key, label: String(label || key).trim() || key };
    const cl = Number(contextLength);
    if (Number.isFinite(cl) && cl > 0) item.contextLength = Math.round(cl);
    seen.set(key, item);
  };
  if (Array.isArray(discovered)) {
    for (const item of discovered) add(item && item.id, item && item.label, item && item.contextLength);
  } else if (config && config.model) {
    add(config.model, `${config.model} (当前选择)`);
  }
  return [...seen.values()];
}

// Query the installed Kimi Code CLI itself, which is the source of truth for OAuth-managed and custom
// providers. This is local/read-only and avoids baking account-specific aliases into Ruyi.
const kimiModelProbeChildren = new Set();
function stopKimiModelProbes() {
  for(const child of kimiModelProbeChildren)if(child.exitCode===null&&child.signalCode===null)killChildTree(child.pid);
}
function discoverKimiModels(config) {
  if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
  const fallback = kimiModelList(config);
  const selected = selectedAgentCli({ ...(config || {}), agentCliType: 'kimi' });
  if (!selected.path) return Promise.resolve({ ok: false, models: fallback, discoveredCount: 0, error: '未检测到 Kimi Code CLI' });
  return new Promise(resolve => {
    let child;
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => {
      try { if (child && !child.killed) child.kill(); } catch { /* best effort */ }
      finish({ ok: false, models: fallback, discoveredCount: 0, error: '读取 Kimi Code 模型列表超时' });
    }, 10000);
    try {
      const launch = prepareAgentCliSpawn('kimi', selected.path, ['provider', 'list', '--json'], { everywhere: true });
      child = cp.spawn(launch.command, launch.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...launchOptions(launch) });
      if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
      kimiModelProbeChildren.add(child);child.once('close',()=>kimiModelProbeChildren.delete(child));
    } catch (error) {
      finish({ ok: false, models: fallback, discoveredCount: 0, error: `无法启动 Kimi Code CLI: ${redact(error && error.message || String(error))}` });
      return;
    }
    child.stdout.on('data', chunk => { if (stdout.length < 1024 * 1024) stdout += decodeClaudeCliText(chunk); });
    child.stderr.on('data', chunk => { if (stderr.length < 64 * 1024) stderr += decodeClaudeCliText(chunk); });
    child.on('error', error => finish({ ok: false, models: fallback, discoveredCount: 0, error: `无法启动 Kimi Code CLI: ${redact(error && error.message || String(error))}` }));
    child.on('close', code => {
      if (settled) return;
      if (code !== 0) {
        finish({ ok: false, models: fallback, discoveredCount: 0, error: redact(stderr.trim() || `Kimi Code CLI 退出码 ${code}`).slice(0, 1000) });
        return;
      }
      const parsed = safeJsonParse(stdout.trim(), null);
      const rawModels = parsed && parsed.models && typeof parsed.models === 'object' ? parsed.models : null;
      if (!rawModels || Array.isArray(rawModels)) {
        finish({ ok: false, models: fallback, discoveredCount: 0, error: 'Kimi Code 返回了无法识别的模型列表' });
        return;
      }
      const discovered = [];
      for (const [alias, raw] of Object.entries(rawModels).slice(0, 100)) {
        const id = String(alias || '').trim();
        if (!id) continue;
        const item = raw && typeof raw === 'object' ? raw : {};
        const display = String(item.displayName || item.model || id).trim() || id;
        discovered.push({ id, label: display === id ? id : `${display} · ${id}`, contextLength: Number(item.maxContextSize) || undefined });
      }
      finish({ ok: true, models: kimiModelList(config, discovered), discoveredCount: discovered.length });
    });
  });
}

// ============================================================================
// 第30波(编排按难度选模型):让 AI 编排者(orchestrate_agents/spawn_agent/propose_task)按任务难易【自主】为
// 不同节点选模型。机制其实已在(node.model 优先级链贯通两引擎),补齐:①能力档位提示 buildModelHint(让 AI 知道
// 每个模型强弱,按引擎分组防选错)②'inherit' 归一为空(修 OpenAI 把字面量当模型发失败)③toolTier 兜底(opt-in)。
// 对抗轮教训(改这块务必记牢):
//  - 【不】在通用写入点对 node.model 做白名单丢弃 —— 人工在编辑器/模板里填的 live 发现但未进 knownModels 的真实
//    模型会被误杀(回归);显式 model 一律尊重原样,幻觉靠【引擎分组的 hint 强引导】规避,填错则节点可见失败(errorClass)。
//  - buildModelHint / tier 兜底必须【引擎感知】:offlineModelList 混着 Claude 预设别名(opus/sonnet/haiku)与 provider
//    模型,给 openai 节点选 Claude 别名必失败。故 hint 按引擎分组、tier 池排除预设别名。
//  - 'inherit' 两引擎都用【空】表达"用默认":Claude runner 7109 剥 inherit,OpenAI runner 7639 不剥会把字面量当模型。
// 从模型 id/label 启发式推断能力档位。用户 extraModels 的 "id|Label" 标签(可含 强/均衡/快)一并参与。纯串匹配,无网络。
function modelCapabilityTier(id, label) {
  const s = (String(id || '') + ' ' + String(label || '')).toLowerCase();
  // 对抗轮 P3:'plus' 移出 strong(qwen-plus/glm-4-plus 是中档,误判会把难节点分给弱模型);pro/max/opus 等保留。
  if (/(opus|ultra|large|huge)|[-_ ]max\b|[-_ ]max$|\bmax[-_ ]|[-_ ]pro\b|405b|235b|72b|70b|32b|旗舰|高级|reasoner|thinking/.test(s)) return 'strong';
  if (/flash|mini|lite|small|turbo|nano|air|tiny|fast|haiku|8b|7b|4b|3b|1\.5b|轻量|极速/.test(s)) return 'fast';
  if (/[·\s【\[]强[·\s】\]]|^强|强$/.test(s)) return 'strong'; // 标签里的裸"强"(避免误吞 model id 里的偶发字)
  if (/[·\s【\[]快[·\s】\]]|^快|快$/.test(s)) return 'fast';
  return 'balanced';
}
const MODEL_TIER_LABEL = { strong: '强', balanced: '均衡', fast: '快' };
const MODEL_TIER_USE = { strong: '复杂推理/综合/裁判/难题', balanced: '一般实现与分析', fast: '简单/大批量/检索类节点' };
const CLAUDE_ALIAS_IDS = new Set(['opus', 'sonnet', 'haiku']); // Claude CLI 内建别名(44e:仅引擎归属判定用 —— 用户 knownModels/extraModels 里的别名串仍归 Claude 侧、防混入 openai 组;不再进显示列表)
// 供编排者(AI)选型的可选模型清单 + 能力档位 + 按难度选型指引。【引擎分组】:OpenAI 节点用 provider 模型 + 用户
// 自定义(非预设);Claude 节点用代理发现缓存 ∪ 用户持有的别名(第44波,替代原硬编码版本型号;44e 别名出列表)。防 AI 给
// openai 节点选 Claude 别名(必失败)。label 扁平化防注入。
async function buildModelHint(config, provider) {
  const proxyCache = await getProxyModelsCache();
  const all = (await offlineModelList(config, proxyCache)).filter(m => m.id);
  // 设了子代理首选服务商,子代理就在那一家跑:清单要给那一家的。修前给的是主对话这家的,模型照单挑一个,发过去就是 404。
  provider = findChatProvider(config, config && config.subagentPreferredProvider).provider || provider;
  // OpenAI 组【优先用当前激活 provider 声明的模型】—— 只有它们对该 provider 真实可用;knownModels/config.model 可能
  // 是【别的 provider】的模型(如 deepseek 激活时 knownModels 里的 qwen 属 dashscope),混进来会诱导 AI 选了必失败。
  // 直接从 provider.models 构建(它们未必在 offlineModelList 里),label 命中 offlineModelList 则取其 label。
  const provList = []; const seenP = new Set();
  const addP = id => { id = String(id || '').trim(); if (id && !seenP.has(id) && !CLAUDE_ALIAS_IDS.has(id)) { seenP.add(id); const f = all.find(m => m.id === id); provList.push(f || { id, label: id }); } };
  if (provider) { if (Array.isArray(provider.models)) for (const x of provider.models) addP((x && x.id) || x); if (provider.model) addP(provider.model); }
  // provider 声明了模型 → 只列这些;什么都没声明(自建单模型)→ 退回非预设自定义(尽力)。
  // 第44波: Claude 组 = 别名 ∪ 代理发现缓存(API 真实清单);openai 兜底池同步排除两者(防跨引擎诱导选错必失败)。
  const claudeCacheIds = new Set(proxyCache.models.map(m => m.id));
  const openaiModels = provList.length ? provList : all.filter(m => !CLAUDE_ALIAS_IDS.has(m.id) && !claudeCacheIds.has(m.id));
  const claudeModels = all.filter(m => CLAUDE_ALIAS_IDS.has(m.id) || claudeCacheIds.has(m.id)); // 别名(用户持有的) + 代理缓存(Claude)
  const fmt = m => { const t = modelCapabilityTier(m.id, m.label); const lb = m.label && m.label !== m.id ? '（' + String(m.label).replace(/\s+/g, ' ').trim() + '）' : ''; return `- ${m.id}【${MODEL_TIER_LABEL[t]}·${MODEL_TIER_USE[t]}】${lb}`; };
  const parts = [];
  // 用户点名别家(「交给 X 去做」)时要知道有这么一家、叫什么:修前只能去翻配置文件或猜。
  const others = findChatProvider(config, '').list.filter(p => p.id !== (provider && provider.id)).slice(0, 8)
    .map(p => providerName(p).replace(/\s+/g, ' ') + ':' + ((Array.isArray(p.models) ? p.models : []).slice(0, 4).map(m => String((m && m.id) || m)).join(', ') || p.model || '未列模型'));
  const othersText = others.length ? '\n\n其他配置好的服务商(用户点名才用,providerId 写名字即可):' + others.join(';') : '';
  if (openaiModels.length + claudeModels.length < 2) return othersText;   // 只有一个可用的,没什么可选
  if (openaiModels.length) parts.push('OpenAI 引擎节点(engine:openai)可选' + (provList.length ? '(服务商 ' + providerName(provider).replace(/\s+/g, ' ') + ')' : '') + ':\n' + openaiModels.slice(0, 40).map(fmt).join('\n'));
  if (claudeModels.length) parts.push('Claude 引擎节点(engine:claude)可选:\n' + claudeModels.map(fmt).join('\n'));
  if (!parts.length) return othersText;
  return '\n\n可选模型（node.model 按任务难易自主选;须与节点 engine 匹配;省略 model=用默认模型）:\n'
    + parts.join('\n')
    + '\n按难度选型:简单/大批量节点用【快】省成本提速;核心推理/综合/质量门/难题用【强】保质量;其余用【均衡】。填与引擎不符或不存在的模型会让该节点失败,不确定就省略 model。' + othersText;
}
// 按 toolTier 挑一个档位合适的模型(后端兜底,opt-in agentAutoModelTiering):read→快、exec→强、edit→均衡;
// 目标档缺则顺位降级,全无则空(继承)。【引擎感知】:claude→空(继承 CLI 默认,不替它挑贵模型);openai 从 provider
// 模型 ∪ 用户自定义模型(knownModels/config.model/extraModels)里挑,【排除 Claude 预设别名】(对 openai 无意义)。
// 对抗轮 P3:池扩到 knownModels/config.model,修 provider.models=[] (常见自建配置)时 tier 兜底静默失效。
function tierModelForNode(toolTier, engine, config, provider, proxyCache) {
  if (engine === 'claude') return '';
  // 优先【当前激活 provider 声明的模型】(对该 provider 真实可用);只有 provider 什么都没声明时才退回用户全局
  // 自定义模型(knownModels/config.model,尽力兜底,可能跨 provider —— 但总比 provider.models=[] 时静默失效强)。
  const provIds = [];
  if (provider && Array.isArray(provider.models)) for (const x of provider.models) { const id = String((x && x.id) || x); if (id) provIds.push(id); }
  if (provider && provider.model) provIds.push(String(provider.model));
  let ids;
  if (provIds.length) ids = provIds;
  else { ids = []; for (const raw of (config.extraModels || [])) { const id = String(raw).split('|')[0].trim(); if (id) ids.push(id); } for (const id of (config.knownModels || [])) if (id) ids.push(String(id)); if (config.model) ids.push(String(config.model)); }
  const claudeCacheIds = new Set((proxyCache?.models || []).map(m => m.id)); // 第44波: 缓存的 Claude 端模型同样排除
  const pool = [...new Set(ids)].filter(id => !CLAUDE_ALIAS_IDS.has(id) && !claudeCacheIds.has(id)); // 排除 Claude 别名+代理缓存
  if (!pool.length) return '';
  const want = toolTier === 'exec' ? 'strong' : (toolTier === 'edit' ? 'balanced' : 'fast');
  const order = want === 'strong' ? ['strong', 'balanced', 'fast'] : want === 'fast' ? ['fast', 'balanced', 'strong'] : ['balanced', 'fast', 'strong'];
  for (const t of order) { const hit = pool.find(id => modelCapabilityTier(id, '') === t); if (hit) return hit; }
  return '';
}
// 节点最终 model 解析:显式(原样尊重,'inherit'→空)> 角色按引擎默认 > 按 tier 兜底(opt-in,引擎感知)> 继承(空)。
// 对抗轮:【不】做白名单丢弃 —— 显式 model 无论人工/AI 一律尊重(避免误杀 live 发现/未记住的真实模型,消除回归);
// 'inherit' 归一为空(两引擎都用空表达"用默认";OpenAI runner 不剥 inherit 字面量会当真模型发失败)。
function resolveNodeModel(rawModel, roleModel, toolTier, engine, config, provider, proxyCache) {
  let m = String(rawModel || '').trim().slice(0, 160);
  if (m === 'inherit') m = '';                      // 归一:两引擎"用默认"都用空
  if (m) return m;                                  // 显式非空 → 原样尊重(不白名单丢弃)
  const rm = String(roleModel || '').trim();
  if (rm && rm !== 'inherit') return rm;            // 角色默认(用户配置)
  // 52x: 全局子 agent 优先模型(openai 引擎,跨 provider)--用户显式选择,优先于自动 tier
  if (engine === 'openai' && config && config.subagentPreferredModel) { const pm = String(config.subagentPreferredModel).trim().slice(0, 160); if (pm) return pm; }
  if (config && config.agentAutoModelTiering) { const t = tierModelForNode(toolTier, engine, config, provider, proxyCache); if (t) return t; }
  return '';                                        // 继承 / provider 兜底链
}

// Best-effort live model list from the intranet proxy's /v1/models. NEVER throws (returns [] on any
// problem: no base URL, offline, timeout, non-2xx, bad JSON). Auth/URL come from config or env.
async function fetchProxyModels(config, timeoutMs = 2500) {
  // v1.4.4: reuse the exact same env resolution the real Claude CLI child gets (effectiveAnthropicEnv),
  // so the discovered list can never point at a different endpoint than what actually answers the chat.
  const effEnv = effectiveAnthropicEnv(config);
  const base = String(effEnv.ANTHROPIC_BASE_URL || effEnv.ANTHROPIC_BASE || '').trim().replace(/\/+$/, '');
  if (!base || typeof fetch !== 'function' || typeof AbortController !== 'function') return [];
  const headers = { 'anthropic-version': '2023-06-01' };
  if (effEnv.ANTHROPIC_AUTH_TOKEN) headers['authorization'] = 'Bearer ' + effEnv.ANTHROPIC_AUTH_TOKEN;
  if (effEnv.ANTHROPIC_API_KEY) headers['x-api-key'] = effEnv.ANTHROPIC_API_KEY;
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch { /* ignore */ } }, timeoutMs);
  try {
    const res = await fetch(base + '/v1/models?limit=1000', { headers, signal: ctrl.signal });
    if (!res || !res.ok) return [];
    const body = await res.json();
    const data = Array.isArray(body && body.data) ? body.data
      : Array.isArray(body && body.models) ? body.models
      : Array.isArray(body) ? body : [];
    return data
      .map(m => (typeof m === 'string' ? { id: m, label: m } : { id: String(m.id || m.model || m.name || ''), label: String(m.display_name || m.id || m.model || '') }))
      .filter(m => m.id);
  } catch { return []; }
  finally { clearTimeout(timer); }
}

// Full list surfaced to the UI = proxy (live) ∪ offline, deduped, '默认' first.
// 第44波: 发现成功即更新 sidecar 缓存(setProxyModelsCache 内部做变更比对,没变不写盘)。
async function discoverModels(config) {
  const proxy = (config && config.discoverModelsFromProxy !== false) ? await fetchProxyModels(config).catch(() => []) : [];
  if (proxy.length) await setProxyModelsCache(proxy);
  const seen = new Map();
  const add = (id, label) => { const k = String(id ?? ''); if (!seen.has(k)) seen.set(k, { id: k, label: label || k }); };
  add('', '默认 (CLI 配置)');
  for (const m of proxy) add(m.id, m.label);
  for (const m of await offlineModelList(config)) if (m.id !== '') add(m.id, m.label);
  return { models: [...seen.values()], proxyCount: proxy.length };
}

// 110-1: MCP_TOOLS 原生工具 schema 数组抽至 13f-native-tool-schemas.js。

async function startMcp() {
  if (process.argv.includes('--memory-read-only')) {
    if (typeof MemoryCliHooks.startRelay !== 'function') throw new Error('memory_cli.unavailable');
    return MemoryCliHooks.startRelay();
  }
  if (process.argv.includes('--consumer') || process.env.RUYI_MCP_CONSUMER_ID || process.env.RUYI_MCP_CONSUMER_TOKEN) return PrivacyCore.configHooks.startConsumerMcp();
  return InternalMcpHooks.startRelay();
}

async function installIntegration() {
  await ensureDirs();
  const config = await readConfig();
  const mcpPath = await generateMcpConfig();
  const installer = path.join(externalRoot(), 'resources', 'scripts', 'install-workbench.ps1');
  console.log(`${APP_NAME} integration`);
  console.log('The ruyi entry is the internal active-CLI bridge. Independent apps: create a dedicated connection in Settings > MCP. / ruyi 条目仅用于工作台启动的 CLI；独立应用请在设置的 MCP 页面生成专用连接。');
  console.log(`Data root: ${paths.data}`);
  console.log(`MCP config: ${mcpPath}`);
  console.log(`Claude CLI: ${config.claudePath || '(not configured)'}`);
  if (fs.existsSync(installer)) {
    console.log(`Run installer script: powershell -ExecutionPolicy Bypass -File "${installer}"`);
  }
  if (config.claudePath && existsExecutable(config.claudePath)) {
    // 3.0:先移除旧 id 的登记(win-claude-workbench;没有就报错,忽略),再按新 id 'ruyi' 登记 —— 否则 Claude Code 里
    // 同一个工作台 MCP 会以两个名字各起一个子进程。
    // 逐个作用域删:老版本 node install 登记在 local、安装脚本登记在 user;不带 -s 时同一个 id 在多个作用域里都有会直接报错。
    for (const legacyId of LEGACY_RUYI_MCP_SERVER_IDS) {
      for (const scope of ['local', 'user', 'project']) {
        try { await DesktopShell.runProcess(config.claudePath, ['mcp', 'remove', legacyId, '-s', scope], { cwd: os.homedir(), timeoutMs: 15000 }); } catch { /* 这个作用域里没登记过 */ }
      }
    }
    const result = await DesktopShell.runProcess(config.claudePath, ['mcp', 'add-json', RUYI_MCP_SERVER_ID, JSON.stringify(JSON.parse(await fsp.readFile(mcpPath, 'utf8')).mcpServers[RUYI_MCP_SERVER_ID])], {
      cwd: os.homedir(),
      timeoutMs: 30000,
    });
    console.log(result.stdout || result.stderr || JSON.stringify(result, null, 2));
  }
  // v1.4.3: full sync — settings.json + agent roles + MCP servers
  await syncClaudeCliSettings(config);
  await syncAgentRolesToClaude(config.defaultWorkspace || os.homedir(), config);
  await syncMcpServersToClaude(config);
  console.log('Claude CLI synced: settings+agents+mcp (permissionMode=' + config.permissionMode + ')');
}

// ── 118b: `doctor --human` ─────────────────────────────────────────────────────────────────────────
// 默认输出仍是逐字节不变的 JSON(脚本依赖它);加 --human 才多打一段人话体检,让支持人员可以直接让用户
// 跑一条命令、念出结果,而不必读 JSON。
//
// 文案不在这里重抄一遍:直接读前端 i18n 目录里同一批 health.* 键。之所以不抽公共模块,是因为两端的模
// 块制式本就不通 -- 前端 health-i18n.js 是浏览器原生 ES Module,服务端是 src/*.js 拼接出来的单文件
// CommonJS,任何「共享模块」都得在 public/ 与 src/ 之间新开一条跨制式引用。真正会重复的只剩下面这张
// 严重度小表(纯机器判定,没有文案),人话一个字都不重复。
const DOCTOR_HUMAN_LANGS = Object.freeze(['zh-CN', 'en-US']);
const DOCTOR_HEALTH_SEVERITY = Object.freeze({
  'agent-cli': Object.freeze({ ok: 'ok', bad: 'warn' }),
  'claude-cli': Object.freeze({ ok: 'ok', bad: 'warn' }),
  'data-writable': Object.freeze({ ok: 'ok', bad: 'error' }),
  'server-source': Object.freeze({ ok: 'ok', bad: 'ok' }),
  'mcp-target': Object.freeze({ ok: 'ok', bad: 'warn' }),
  'vendor-libs': Object.freeze({ ok: 'ok', bad: 'warn' }),
  'overlay-integrity': Object.freeze({ ok: 'ok', bad: 'error' }),
  'desktop-control': Object.freeze({
    ready: 'ok', disabled: 'warn', 'not-installed': 'warn',
    'python-missing': 'warn', preparing: 'warn', unreachable: 'error',
  }),
  // 145-W3:与前端 health-i18n.js 的同名两行逐字一致(search-ripgrep 的变体写在 detail 的来源前缀里)。
  'search-ripgrep': Object.freeze({ bundled: 'ok', system: 'ok', env: 'ok', absent: 'warn' }),
  'diagram-renderer': Object.freeze({ ok: 'ok', bad: 'warn' }),
});
// 文案目录。与 helpDocsDir()/staticBase() 同一口径:先看发布件外部目录,再回落打包内相对路径。
function doctorLocaleCatalog(lang) {
  const file = DOCTOR_HUMAN_LANGS.includes(lang) ? lang : 'zh-CN';
  const candidates = [
    path.join(externalRoot(), 'app', 'public', 'locales', `${file}.json`),
    path.join(__dirname, 'public', 'locales', `${file}.json`),
  ];
  for (const full of candidates) {
    try { if (fs.existsSync(full)) return JSON.parse(fs.readFileSync(full, 'utf8')); }
    catch { /* 这一份读不通就试下一个候选 */ }
  }
  return {};
}
// health 条目 -> 变体键。desktop-control / search-ripgrep 的变体写在 detail 的状态前缀里;其余项只有 ok/bad 两态。
function doctorHealthVariant(item) {
  if (!item) return 'bad';
  if (item.id === 'desktop-control') return String(item.detail || '').split(':')[0].trim() || 'not-installed';
  if (item.id === 'search-ripgrep') {
    const token = String(item.detail || '').split(':')[0].trim();
    return Object.prototype.hasOwnProperty.call(DOCTOR_HEALTH_SEVERITY['search-ripgrep'], token) ? token : 'absent';
  }
  return item.ok ? 'ok' : 'bad';
}
function doctorHealthSeverity(item) {
  const table = DOCTOR_HEALTH_SEVERITY[item && item.id];
  if (!table) return item && item.ok ? 'ok' : 'warn';
  return table[doctorHealthVariant(item)] || (item && item.ok ? 'ok' : 'warn');
}
// 只做 {{name}} 占位替换 -- 与前端 i18n interpolate 同一约定,不引入任何模板引擎。
function doctorFill(text, params) {
  return String(text || '').replace(/{{\s*([\w.-]+)\s*}}/g, (_m, key) => (params && key in params ? String(params[key]) : ''));
}
// 把 health[] 渲染成人话行。返回字符串数组(便于测试逐行断言),不直接 console.log。
function doctorHumanLines(health, catalog) {
  const pick = (key, fallback) => (typeof catalog[key] === 'string' && catalog[key] ? catalog[key] : fallback);
  const lines = [pick('health.cli.title', 'Ruyi health check')];
  for (const item of Array.isArray(health) ? health : []) {
    if (!item || item.id === 'claude-cli') continue; // claude-cli 与 agent-cli 是同一件事的旧别名,人话输出只列一次
    const id = String(item.id || '');
    const known = typeof catalog[`health.item.${id}.label`] === 'string';
    const variant = doctorHealthVariant(item);
    const severity = doctorHealthSeverity(item);
    const label = known ? catalog[`health.item.${id}.label`] : pick('health.item.unknown.label', 'Other check');
    const count = Number((String(item.detail || '').match(/(\d+)/) || [])[1] || 0);
    const hint = known
      ? doctorFill(catalog[`health.item.${id}.hint.${variant}`] || catalog[`health.item.${id}.hint.bad`] || '', { count })
      : pick(`health.item.unknown.hint.${item.ok ? 'ok' : 'bad'}`, '');
    const next = known ? String(catalog[`health.item.${id}.next.${variant}`] || '') : '';
    lines.push(`[${pick('health.status.' + severity, severity)}] ${label}`);
    if (hint) lines.push('    ' + hint);
    if (severity !== 'ok' && next) lines.push('    ' + pick('health.action.howto', 'What to do') + ': ' + next);
    lines.push('    ' + pick('health.tech.toggle', 'Technical details') + ': ' + id + ' · ' + String(item.detail || ''));
  }
  return lines;
}

async function doctor(argv) {
  await ensureDirs();
  const config = await readConfig();
  const mcpConfigPath = await generateMcpConfig();
  const info = {
    app: APP_NAME,
    version: VERSION,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    isPkg: isPkg(),
    exePath: exePath(),
    dataRoot: paths.data,
    configPath: paths.config,
    mcpConfigPath,
    claudePath: config.claudePath,
    claudeDetected: detectClaudePath(),
    claudeWorks: Boolean(config.claudePath && existsExecutable(config.claudePath)),
    resourcesRoot: path.join(externalRoot(), 'resources'),
  };
  console.log(JSON.stringify(info, null, 2));
  // 118b: 加法开关。没有 --human 时上面的 JSON 就是全部输出,与历史逐字节一致。
  if (!(argv && (argv.human === true || argv.human === '1' || argv.human === 'true'))) return;
  // 刻意不在这里预热能力缓存:getCapabilities(force) 会真去把桌面 MCP 桥起来,子进程会把一次性 CLI
  // 的事件循环吊住(实测不退出)。所以 CLI 的桌面控制在冷缓存下如实报「正在准备中」,不为一行文案
  // 换一个会挂住的命令。
  const { health } = await computeHealth(config).catch(() => ({ health: [] }));
  const catalog = doctorLocaleCatalog(String(config.locale || ''));
  console.log('');
  for (const line of doctorHumanLines(health, catalog)) console.log(line);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) out[key] = true;
      else {
        out[key] = next;
        i += 1;
      }
    } else {
      out._.push(arg);
    }
  }
  return out;
}
