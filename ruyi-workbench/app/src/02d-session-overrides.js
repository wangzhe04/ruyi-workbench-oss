// 02d-session-overrides.js - 架构还债批 3·B: 从 02-session-store.js 搬出的会话级内存覆盖表(引擎路由/权限档/桌面工具的 live-turn stale-save guard;纯搬家,零行为变更)。
const sessionEngineRouteOverrides = new Map(); // live-turn stale-save guard for UI route changes
const sessionEngineRouteScopeOverrides = new Map(); // 与路由同寿命，守住显式“仅此任务”的选择
// 116-2a(27 号文 §3.3/§8.6 线程权限就地快切):会话级权限档的内存权威副本 —— 与上面那张 engineRoute
// 覆盖表同款「live-turn stale-save guard」。值为档名,或 ''(= 用户清除了会话级设置,回落全局)。
// 为什么需要它:活回合手里那份会话内存副本是回合开始时的快照,不带用户刚切的权限档;它的收尾 save
// 会把整个会话头写回「没有该字段」的样子。loadSession / saveSession 两侧都应用这张表,任何顺序下
// 快切都不会被回合的陈旧副本吞掉,也让「点开即换、立即生效」对所有读者(含还没落盘的那一刻)成立。
// 表为空时全部应用点都是零操作 —— 没有设过会话级权限的会话(含全部存量会话)行为逐字节不变。
const sessionPermissionModeOverrides = new Map();
// 会话头 permissionMode 的白名单归一:''/null/非法值一律归成 ''(= 清除会话级设置,回落全局默认)。
function normalizeSessionPermissionMode(value) {
  const mode = value == null ? '' : String(value);
  return PERMISSION_MODES.includes(mode) ? mode : '';
}
// 会话级权限档的读形:合法则返回档名,否则 null(【不】在这里填全局值 —— 见 sessionMeta 的注释)。
function sessionPermissionModeOf(o) {
  const mode = normalizeSessionPermissionMode(o && o.permissionMode);
  return mode || null;
}
// 把内存覆盖表盖到一个会话对象/会话头上(装载时与落盘前各一次)。没有条目就原样返回。
function applySessionPermissionModeOverride(session) {
  const id = session && session.id;
  if (!id || !sessionPermissionModeOverrides.has(id)) return session;
  const mode = sessionPermissionModeOverrides.get(id);
  if (mode) session.permissionMode = mode; else delete session.permissionMode;
  return session;
}
// 此刻的会话级档(只有这个进程里改过的才有条目);'' = 清除过,回落全局,与没有条目一样返回 null。
function liveSessionPermissionMode(id) {
  const mode = sessionPermissionModeOverrides.get(String(id || ''));
  return mode ? mode : null;
}

const permissionModeStricter = (mode, than) => AGENT_ROLE_MODE_RANK[agentRoleParentMode(mode)] < AGENT_ROLE_MODE_RANK[agentRoleParentMode(than)];

// ── 活着的工作按【此刻】的权限干活(3.3) ──
// 一回合可以跑几小时,自动续跑的任务一连几十回合。修前档位只在开头解析一次:第一回合里改严,第二回合起又按旧档写文件、跑命令,
// 而线程上一直显示着严的那一档。现在:
//   · 每一回合(含自动续跑、排队等到的)开工前重新解析(roundRights),并记下那一刻线程的档(config.permissionModeBasis);
//   · 回合里每一步拿此刻的线程档和它比:线程的档变了,就按变了的走;没变过,仍按这一回合解析出来的走。
// 线程的档 = 会话级设置,没有就是全局默认 —— 与线程上显示的是同一个,所以改全局默认、清除会话级设置也算改。
// 带了请求级档的回合(定时任务、交办卡)只跟着改严,不跟着改宽:那是这一单自己定下的上限(117m-A6)。
// 本模块不依赖设置与事件总线(不进环):读设置、此刻手上的那一份、往外说一声,都由 04 填进来。
const LiveRightsHooks = { readConfig: async () => null, settingsNow: () => null, emit: () => {} };
const settingsPermissionMode = () => permissionModeFrom(LiveRightsHooks.settingsNow());   // 全局默认档的此刻值;'' = 这个进程还没读过设置,判不出改没改
function permissionModeBasisOf(own) {
  return { own: normalizeSessionPermissionMode(own), global: settingsPermissionMode() };
}
function permissionModeNow(sessionId, config, basis = config && config.permissionModeBasis) {
  const given = String(config && config.permissionMode || 'default'), id = String(sessionId || '');
  if (!basis) return given;
  const was = basis.own || basis.global;
  const now = (sessionPermissionModeOverrides.has(id) ? sessionPermissionModeOverrides.get(id) : basis.own) || settingsPermissionMode();
  if (!now || !was || now === was || (config.permissionModeFromRequest === true && !permissionModeStricter(now, given))) return given;
  return now;
}
// 派助手的那一刻:这一批按 mode 干活,并记下此刻线程的档。之后「线程的档变没变」从这里算起,不从回合开头算 ——
// 回合开头每步都问、中途放宽、派了助手、再改回每步都问,和开头比是「没变」,和派它时比是改严了。mode 要和这一句在同一步里算出来。
// 线程自己的档从会话上读:上一次打开程序时设下的只在文件里,覆盖表里没有。
function helperLaunch(session, config, mode) {
  return { config: { ...config, permissionModeBasis: permissionModeBasisOf(applySessionPermissionModeOverride(session).permissionMode) }, permModeOverride: mode };
}
// 不在回合里起的(面板、续跑、重试):线程此刻的档。session 与 config 可能是几步之前读的。
const threadPermissionModeNow = (session, config) => resolvePermissionMode({ session: applySessionPermissionModeOverride(session), config: settingsPermissionMode() || config });
// 助手按派它时定下的档 given 干活;线程的档在那之后改严了,助手跟着严,改宽了不跟(given 是上限)。返回读「此刻」的函数。
// given 可以比那一刻的线程宽(方案批准过、这一单自己带了档):线程的档没有变过,照 given。
// follows:能当场问人的交办节点、没有另外给过档的助手,线程改宽了也跟(请求级的上限仍然算数)。
function helperPermissionMode(session, config, given, follows = false) {
  const sessionId = session && session.id, basis = config.permissionModeBasis || permissionModeBasisOf(session && applySessionPermissionModeOverride(session).permissionMode), at = String(given || config.permissionMode || 'default');
  const limit = { permissionMode: at, permissionModeFromRequest: !follows || config.permissionModeFromRequest === true };
  const now = () => { const mode = permissionModeNow(sessionId, limit, basis); return mode === at ? given : mode; };
  return Object.assign(now, { tightened: () => permissionModeStricter(permissionModeNow(sessionId, limit, basis), at) });
}
// Claude Code / Kimi Code 的进程自己此刻按哪一档问人:它确认过的那一档,没确认过就是起进程时的。reg.permissionMode 是线程该按的那一档。
// 两者对不上时(它没接住改动),凡是经如意的调用都由如意按线程的档把关,不能当作「它自己已经问过了」。
const cliEngineMode = reg => String(reg && (reg.permissionModeTaken || reg.permissionModeAtSpawn || reg.permissionMode) || '');
const cliBehindThread = reg => Boolean(reg && reg.permissionModeAtSpawn && permissionModeStricter(reg.permissionMode, cliEngineMode(reg)));
// 一回合开工前:档位、两个总开关、「始终允许」的工具按此刻的设置重新来;模型、路由和其余设置仍是这一次运行开头的。
// 设置读不出来就照旧。runBasis:整次运行开头时线程的档 —— 请求级的上限要跟着在哪一回合改严的都算。
async function roundRights({ config, session, request = '', runBasis = null }) {
  applySessionPermissionModeOverride(session); applySessionDesktopToolsOverride(session);
  const now = await LiveRightsHooks.readConfig().catch(() => null) || config, { permissionModeFromRequest: _, ...rest } = config;
  const mode = request ? permissionModeNow(session.id, { permissionMode: request, permissionModeFromRequest: true }, runBasis) : resolvePermissionMode({ session, config: now });
  return { ...rest, allowCommandTools: now.allowCommandTools, allowDesktopTools: now.allowDesktopTools, toolAllowRules: now.toolAllowRules,
    permissionMode: mode, permissionModeBasis: permissionModeBasisOf(session.permissionMode), ...(request ? { permissionModeFromRequest: true } : {}) };
}
// 交给工具看的那一份设置:中途改过档的,带的是此刻的档(智能自动能不能写到工作文件夹外面、删大文件要不要先问)。
function configWithModeNow(sessionId, config, basis = config.permissionModeBasis) {
  const mode = permissionModeNow(sessionId, config, basis);
  return mode === config.permissionMode ? config : { ...config, permissionMode: mode };
}
// 一次工具调用之前:「允许执行命令」「允许桌面控制」和「始终允许」的此刻值。开头就关着的仍算关着(工具本来就没给模型)。
// 工作区权限同一条:开头关着的文件夹这一回合一直关着 —— 此刻的设置里已经没有那一行(人把它从工作区表里删了)不把开关还回来,
// 删一行工作区不是「在这里可以改」;只有还留着、而且开着的那一行才算人把它打开。此刻的设置里没有这张表就照开头的那张。
async function configAtCall(config, session = null) {
  if (session) applySessionDesktopToolsOverride(session);
  const now = await LiveRightsHooks.readConfig().catch(() => null);
  if (!now) return config;
  const on = key => config[key] !== false && now[key] !== false;
  const rowKey = row => { const p = row && typeof row.path === 'string' ? row.path.trim() : ''; return p ? (process.platform === 'win32' ? p.replace(/\//g, '\\').toLowerCase() : p).replace(/[\\/]+$/, '') : ''; };
  const live = Array.isArray(now.workspaces) ? now.workspaces : null, open = live ? new Set(live.map(rowKey).filter(Boolean)) : new Set();
  const kept = live ? (Array.isArray(config.workspaces) ? config.workspaces : []).filter(row => rowKey(row) && [row.read, row.write, row.execute].includes(false) && !open.has(rowKey(row))) : [];
  return { ...config, allowCommandTools: on('allowCommandTools'), allowDesktopTools: on('allowDesktopTools'), toolAllowRules: now.toolAllowRules,
    workspaces: live ? [...live, ...kept] : (now.workspaces ?? config.workspaces) };
}

// Missing follows the service. An explicit empty string requests the model default.
const sessionEffortOverrides = new Map();
function applySessionEffort(session, chosen = sessionEffortOverrides.get(session.id)) {
  if (chosen !== undefined) session.threadEffort = chosen;
  return session;
}

// What a thread is given to remember (00e), as the one writer of it stored it last (02 saveSession with `threadMemory`). Whoever holds a copy of the thread for a
// while - a turn that waited for its folder, a helper between two requests, a step of a workflow - looks here again before he sends. No row: nothing has been
// changed since the program was started, and the copy is right. revision: of the four fields; who sends a whole list says from which one he made it.
const threadMemoryStored = new Map(), THREAD_MEMORY_NONE = Object.freeze({ memories: [], memoriesExplicit: true, memoryExclusions: [] });
function applyThreadMemory(session) {
  const now = session && threadMemoryStored.get(session.id);
  if (now) putThreadMemory(session, now);
  return session;
}
const threadMemoryRev = session => crypto.createHash('sha256').update(JSON.stringify(cleanThreadMemory(session))).digest('hex').slice(0, 16);

// ── 「这条线程里,这个操作不再问我」到哪里为止(3.3) ──
// 同意由各扇窗口自己记着(js/thread-consent.js),这里只管「从哪一刻起不算了」:人把线程的档改严、改严全局默认、按了停止。
// 每条权限请求带上此刻的记号;窗口拿它和自己记下的比,旧的就照问。另推一帧,让页面上那一句当场收起。
const CONSENT_RUN = Date.now().toString(36), threadConsentEnds = new Map();
let consentEndCount = 0, consentEndForAll = 0;
const threadConsentMark = sessionId => `${CONSENT_RUN}:${Math.max(consentEndForAll, threadConsentEnds.get(String(sessionId || '')) || 0)}`;
function endThreadConsent(sessionId = '') {
  const id = String(sessionId || '');
  consentEndCount += 1;
  if (id) threadConsentEnds.set(id, consentEndCount); else { consentEndForAll = consentEndCount; threadConsentEnds.clear(); }
  LiveRightsHooks.emit('thread.consent_ended', { sessionId: id, mark: threadConsentMark(id) });
}
let consentSettingsMode = '';
LiveRightsHooks.settingsWritten = payload => {
  // 和两处比:上一次写下的,和写之前手上那一份(打开程序后的第一次改动只有它;手改过 config.json 的两份会不一样)。
  const mode = permissionModeFrom(payload), before = [consentSettingsMode, permissionModeFrom(payload.permissionModeBefore)];
  consentSettingsMode = mode;
  if (mode && before.some(was => was && permissionModeStricter(mode, was))) endThreadConsent();
};

// 「帮我盯着 / 别盯了」(stewardWatch)的此刻值。线程停下来等人时回合还活着,会话头要等收尾才落盘 —— 而用户多半正是在
// 这时候把它交给管家的(2026-12-22)。读这个标志一律走 stewardWatchOf,不直接读 head.stewardWatch。
const sessionWatchOverrides = new Map();   // id -> true | false
function stewardWatchOf(head) {
  const id = head && head.id;
  return id && sessionWatchOverrides.has(id) ? sessionWatchOverrides.get(id) : (head ? head.stewardWatch : undefined);
}

// ── 117z-E2 提交①(27 号文 §11.21.3):会话级【桌面工具】覆盖 ───────────────────────────────
// 修前 `allowDesktopTools` 是【全局唯一】的一把闸(07-autonomy:99),在 buildOpenAiTools 的注册层
// 决定桌面工具要不要提供给模型;没有任何会话级覆盖。本波加的是【另一把钥匙】,不动那把全局闸:
//   · session.desktopTools === true   -> 这条线程拿得到桌面工具(与全局值无关);
//   · session.desktopTools === false  -> 这条线程拿不到(与全局值无关);
//   · 缺席 / null                     -> 跟随全局 allowDesktopTools(= 全部存量会话的行为逐字节不变)。
// 三态而不是布尔:两态分不出「这条线程自己定了」与「跟着全局走」,与 permissionMode 的 chip 同一条
// 理由(见 sessionMeta 里那段注释)。
function normalizeSessionDesktopTools(value) {
  if (value === true) return true;
  if (value === false) return false;
  return null;   // null/''/缺席/任何野值 -> 跟随全局(fail-open 到【修前行为】,不是 fail-open 到放行)
}
// 读形:true / false / null(null = 没设过会话级覆盖)。
function sessionDesktopToolsOf(o) {
  return normalizeSessionDesktopTools(o && o.desktopTools);
}
// 与 sessionPermissionModeOverrides 同款「live-turn stale-save guard」:活回合手里那份会话内存副本是
// 回合开始时的快照,不带刚写下的覆盖值;它的收尾 save 会把整个会话头写回「没有该字段」的样子。
// loadSession / saveSession 两侧都盖一次,任何顺序下这次改动都不会被回合的陈旧副本吞掉。
// 表为空时全部应用点都是零操作 —— 没设过会话级桌面覆盖的会话(含全部存量会话)行为逐字节不变。
const sessionDesktopToolsOverrides = new Map();   // id -> true | false | null(null = 清除,回落全局)
function applySessionDesktopToolsOverride(session) {
  const id = session && session.id;
  if (!id || !sessionDesktopToolsOverrides.has(id)) return session;
  const value = sessionDesktopToolsOverrides.get(id);
  if (value === null) delete session.desktopTools; else session.desktopTools = value;
  return session;
}
