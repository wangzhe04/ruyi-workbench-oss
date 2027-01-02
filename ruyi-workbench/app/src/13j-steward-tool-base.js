// ============================================================================
// 第 117 波 T1(32 号文 §2.1「拆 13g-steward.js」):管家工具面的共享底座。
//
// 落点(transport 层,manifest 中位于 13i-steward-inbox.js 之后、13k-steward-threads.js 之前)。
// T1 拆分:原 13g-steward.js 已 2088 行,`steward-runner.static.e2e.js` ①「13g 不超过 SPEC 目标
// 2000 行」在 HEAD 上长期是红的,而 31 号文七轴还要往管家里加 8-12 个工具。按「谁被谁引用」把它
// 拆成四个文件,拼接顺序即依赖方向,零新增前向边:
//   · 13j-steward-tool-base.js(本文件)—— 两个工具族都要用的共享面:常量、稳定信封、门控壳用的
//     失败信封、会话头读取与线程小工具、决策日志(写与只读)、记忆存储、深读预算、每回合配额桶、
//     速查线程的两条判据。它被下面三个文件引用,故排在最前;
//   · 13k-steward-threads.js —— 线程族(tier edit):派活原语 + thread_* / quick_ask /
//     threads_search / 收件箱行增强;
//   · 13l-steward-ops.js —— 观察族 / 决策族 / 记忆族 / 设置族 / 内容管理族;
//   · 13g-steward.js —— 管家域路由、记忆面板、工具门控壳与 StewardHooks 注册表(排在最后,
//     因为注册表要引用上面两个文件里的 stewardImpl*,排在后面才是后向边)。
// 本次拆分是【纯搬家】:所有函数体逐字节不变,新写的只有各文件的头部注释。
//
// 依赖纪律(§11.3「不得新增前向边」):本文件只引用拼接顺序在它之前的模块符号
// (00/01/02/04/06i/13i …),全部后向边;它自己的符号只被 13k/13l/13g/13h 引用,同样是后向边。
//
// 下面这段 116c 的横幅逐字节原样保留。其中「真实实现全在这里」如今指的是
// 13j/13k/13l/13g 这四个文件合起来的「13g 族」,不再只是一个文件;四条铁律一字未改,
// 对整个族同样成立。
// ============================================================================

// ════════════════════════════════════════════════════════════════════════════
// 第 116 波 116c(27 号文 §3.5 工具面 / §4 记忆层 / §11.2 读预算):管家工具集实现。
//
// 定位:12-tool-dispatch.js 里的 17 个 steward_* handler 只写一行 `StewardHooks.xxx(args, ctx)`,
// 真实实现全在这里。这样 12(工具层)→ 06i(引擎层命名空间)是后向边,13g(传输层)单向往 06i 挂方法,
// 全程零新增前向边。
//
// 铁律(§3.4 红线 + §3.3):
//   ① 管家「动如意」,不「动世界」—— 本文件不提供任何文件读写/shell/桌面/浏览器/联网/git 写能力;
//      要动手就 steward_thread_new / steward_thread_continue 委派给线程,由线程按自己的权限档执行。
//   ② 双重 fail-closed:stewardEnabledV1 !== true -> steward.disabled(零写入);
//      ctx.session.kind !== 'steward' -> steward.forbidden(普通会话即使拿到工具名也调不动)。
//   ③ 管家只能收紧,不能放宽:放行范围一律经 06i 的 stewardMayAct(目标线程 permissionMode, ...);
//      永久豁免清单(stewardToolPermanentlyExempt)在任何权限档都返回 propose_required。
//   ④ 每个写动作追加一行决策日志 `<data>/steward/decisions-v1.ndjson`,带 undoRef 与依据。
// ════════════════════════════════════════════════════════════════════════════

// ── 落盘常量(两个新面,已登记进 durable-state-inventory)────────────────────────────────────
const STEWARD_DECISIONS_FILE = 'decisions-v1.ndjson';
const STEWARD_MEMORY_FILE = 'memory-v1.json';
const STEWARD_MEMORY_SCHEMA = 1;

// ── 工具面数值口径 ──────────────────────────────────────────────────────────────────────
const STEWARD_SEARCH_LIMIT_DEFAULT = 10, STEWARD_SEARCH_LIMIT_MAX = 50;
const STEWARD_READ_TAIL_DEFAULT = 6, STEWARD_READ_TAIL_MAX = 20;
const STEWARD_READ_CHARS_DEFAULT = 12000, STEWARD_READ_CHARS_MIN = 1000, STEWARD_READ_CHARS_MAX = 12000;
const STEWARD_READ_ROW_OVERHEAD = 16;       // 每行的行首开销(角色/回合号那一截),算预算时按行计
const STEWARD_READ_CLIP_MARK = '…';         // 117s-H3:被截了头的那一行的行首标记
const STEWARD_AUDIT_LIMIT_DEFAULT = 20, STEWARD_AUDIT_LIMIT_MAX = 100;
const STEWARD_MISSIONS_LIMIT_DEFAULT = 50, STEWARD_MISSIONS_LIMIT_MAX = 200;   // 第二轮走查 F7:steward_missions 的条数帽子
const STEWARD_TITLE_MAX = 80;
const STEWARD_NOTE_TEXT_MAX = 12000;
const STEWARD_NOTE_PREFIX = '（管家补充）';
const STEWARD_PENDING_SUMMARY_MAX = 12;     // thread_status 里最多列几条待决摘要
const STEWARD_RUNS_MAX = 20;                // runs_status 单次最多返回几个 run digest
// 116-2e:同义合并时保留的来源 ref 上限(§4 ⑥「mergedFrom 最多 5 个来源 ref」)。
const STEWARD_MEMORY_MERGED_FROM_MAX = 5;
const STEWARD_MEMORY_NEW_WINDOW_MS = 24 * 60 * 60 * 1000;  // §4 ⑤「新写入 24 小时内带『新』标记」
const STEWARD_PLAYBOOK_DRAFTS_PER_TURN = 1;                // §3.5 内容管理:起草要调模型,每回合一次
const STEWARD_QUICK_ASKS_PER_TURN = 2;                     // §11.1 第 2 项:速查线程每回合最多两条

// ── 稳定信封 ────────────────────────────────────────────────────────────────────────────
// 形状与 105a observation_recall 同源:{ ok:false, error:<稳定码>, message:<人话> }。error 是模型要
// 分支的机器码,message 只给人看;调用方(模型)对 propose_required / quota_exceeded / steward.busy
// 一律不重试 —— schema description 里写明了。
function stewardFail(code, message, extra) {
  return { ok: false, error: String(code), message: String(message || code), ...(extra && typeof extra === 'object' ? extra : {}) };
}

// ── 小工具 ──────────────────────────────────────────────────────────────────────────────
function stewardClampInt(value, min, max, dflt) {
  const n = Number(value);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.round(n)));
}
// 会话头的原始 kind(未经 sessionKind 归一)。管家会话过滤与目标合法性判定都靠它。
async function stewardReadSessionHead(sessionId) {
  const sid = safeSessionId(sessionId);
  if (!sid) return null;
  try {
    const head = await readSessionHeadResilient(sid);   // M3-2c: 唯一解密读口
    // 116-2a: 这条读路径绕过 loadSession(只要头,不装正文),所以要自己盖一次会话级权限档的内存
    // 覆盖表 —— 否则用户刚在活回合期间切了档、还没落盘,管家读到的就是旧档(见 02 的覆盖表头注)。
    return head && typeof head === 'object' ? applySessionPermissionModeOverride(head) : head;
  } catch { return null; }
}
function stewardRawKind(head) {
  const k = head && head.kind;
  return (typeof k === 'string' && k) ? k : (head && head.mission ? 'mission' : 'quick_ask');
}
// 线程的【生效】权限档 = resolvePermissionMode 的会话级 > 全局两层(§3.3「新线程用全局默认权限」)。
// 116-2a:改为直调 01-config 的解析器,与回合执行侧(runSessionTurn)用的是同一个函数、同一张白名单 ——
// 管家判「我能不能替它答」与线程实际按哪档执行,从此不可能各算各的。请求级那一层是回合内临时值,
// 不在会话头上,管家看不到也不该看到(它只对那一单当前执行链有效)。
function stewardThreadPermissionMode(head, config) {
  return resolvePermissionMode({ session: head, config });
}
function stewardLastAssistantText(session) {
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === 'assistant' && String(m.content || '').trim()) return String(m.content);
  }
  return String((session && session.summary) || '');
}
// 117s-H1:这一回合的交付正文 = turnSeq 对得上的【最后一条】助手话(09-workflow.js:3079 落盘时每条
// 助手消息都带 turnSeq);不知道回合号、或那一回合没有非空正文时退到整份会话的最后一条非空助手话
// (与 stewardLastAssistantText 同一口径,但【不】退到 session.summary —— 摘要不是交付)。
function stewardTurnAssistantText(session, turnSeq) {
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  const want = Math.max(0, Number(turnSeq) || 0);
  let matched = '', last = '';
  for (const m of messages) {
    if (!m || m.role !== 'assistant') continue;
    const text = String(m.content == null ? '' : m.content);
    if (!text.trim()) continue;
    last = text;
    if (want > 0 && Number(m.turnSeq) === want) matched = text;
  }
  return matched || last;
}

function stewardEngineOf(head) {
  const route = (head && head.engineRoute && typeof head.engineRoute === 'object') ? head.engineRoute : null;
  if (!route) return { engine: '', model: '' };
  return {
    engine: route.engine === 'openai' ? 'openai' : (route.agentCliType || 'claude'),
    model: String(route.model || ''),
    providerId: String(route.providerId || ''),
  };
}

// ── 决策日志(§3.5「所有写工具返回 undoRef,决策日志记录」)───────────────────────────────
// 与 inbox 同款 append-only 纪律:先 repairMissionChangeTornTail 把尾部半行截干净,再整行 appendFile,
// 全部经一条 per-process 串行链。开关关时根本走不到这里(门控壳先返回 steward.disabled)。
const stewardDecisionsPath = () => path.join(stewardDir(), STEWARD_DECISIONS_FILE);
let stewardDecisionChain = Promise.resolve();
let stewardDecisionSeq = 0;
// 116-2b:自理动作的溯源基底。13h 在【工具入参】上挂一个内部字段 stewardBasis({inboxSeq,auto,origin}),
// 由下面两个实现并进决策日志的 basis —— 事后能分清「这一次重试是管家自理做的、由第 N 条收件箱
// 事件触发」。它不在工具 schema 里(additionalProperties:false),模型即使编造出来也只影响日志注解,
// 不影响任何判定;args 照旧只记摘要字段,这一坨不进 args。
function stewardBasisOf(args, extra) {
  const raw = (args && typeof args.stewardBasis === 'object' && args.stewardBasis) ? args.stewardBasis : null;
  const base = (extra && typeof extra === 'object') ? { ...extra } : {};
  if (!raw) return base;
  if (raw.inboxSeq != null) base.inboxSeq = Number(raw.inboxSeq) || 0;
  if (raw.auto != null) base.auto = raw.auto === true;
  if (raw.origin) base.origin = String(raw.origin).slice(0, 40);
  // 「没做完就续」自理动作的理由(计划进度 / 回合没收口 / 第几次),给行动流水点开时看;只是注解,不参与任何判定。
  if (raw.reason) base.reason = String(raw.reason).slice(0, 120);
  return base;
}

function stewardDecisionJournal() {
  return WorkDataJournals.create({ file: stewardDecisionsPath });
}
function stewardPreflightDecision() {
  const next = stewardDecisionChain.catch(() => {}).then(() => stewardDecisionJournal().preflight());
  stewardDecisionChain = next.catch(() => {}); return next;
}
StewardHooks.preflightDecision = stewardPreflightDecision;
const stewardRightsNow = new (require('node:async_hooks').AsyncLocalStorage)();   // 4.0: the level under which the tool runs (13g), for the rows below
function stewardAppendDecision(row) {
  const record = {
    seq: 0,
    at: nowIso(),
    tool: String((row && row.tool) || ''),
    args: (row && row.args && typeof row.args === 'object') ? row.args : {},
    targetSessionId: String((row && row.targetSessionId) || ''),
    permissionMode: String((row && row.permissionMode) || ''),
    mayAct: String((row && row.mayAct) || ''),
    undoRef: (row && row.undoRef) || null,
    basis: (row && row.basis && typeof row.basis === 'object') ? row.basis : {},
    pressed: (row && row.pressed) || false,   // 用户亲手按的(true,'page' = 不经管家的按钮):「管家做了什么」里不算它(13h1)。没有这一格的行是旧版本写的
  };
  const level = stewardRightsNow.getStore(); if (level && level !== 'usual') record.rights = level;
  ActivityHooks.stewardDid(record);
  stewardDecisionChain = stewardDecisionChain.catch(() => {}).then(async () => {
    const journal = stewardDecisionJournal(), file = stewardDecisionsPath();
    await journal.preflight();
    const seq = stewardDecisionSeq + 1, line = JSON.stringify({ ...record, seq });
    await journal.append([line], async () => {
      await fsp.mkdir(stewardDir(), { recursive: true });
      await repairMissionChangeTornTail(file);
      await fsp.appendFile(file, line + '\n', 'utf8');
    });
    stewardDecisionSeq = seq; record.seq = seq;
  }).catch(error => { try { logEvent({ kind: 'steward_decision_append_failed', code: String(error && error.code || 'io') }); } catch { /* diagnostic only */ } }); // 记账失败绝不回滚已经做完的动作(与 usage ledger 同款 fire-and-forget 纪律)
  return record;
}

// ── 决策日志的只读面(117e 第 0 步 · §8.6「行动流水」)────────────────────────────────────
// 在 117e 之前决策日志【只有】工具 `steward_audit_tail` 能读 —— 也就是说,只有模型看得见管家做过
// 什么,用户看不见。§8.6 明写「行动流水页按时间列出管家做过的每件事(依据、线程权限、undoRef、
// 费用),支持按线程与按日期过滤」,那需要一条 HTTP 只读面。
//
// 纪律与 inbox 尾窗读取同源(13i stewardReadInboxText/ParseInboxText 的形状):小文件整读、大文件只读
// 尾窗并丢首个半行、坏行整行跳过、文件不存在 = 空(绝不 mkdir —— 开关关时零持久化写入的红线)。
const STEWARD_DECISIONS_LIMIT_DEFAULT = 50;
const STEWARD_DECISIONS_LIMIT_MAX = 200;
const STEWARD_DECISIONS_FULL_READ_BYTES = 8 * 1024 * 1024;
const STEWARD_DECISIONS_TAIL_BYTES = 1024 * 1024;
const STEWARD_DECISIONS_MASK = '••••';

// args 里像密钥的值一律掩码。**判据复用 116-2e 的那一条**(06i 的 STEWARD_CONFIG_SECRET_PATTERN,
// `/apiKey|token|secret|password/i`)—— 不另写第二份正则:两份正则迟早会漂移,而漂移的方向永远是
// 「新面漏掉了旧面拦住的东西」。按【键名】判定(值本身可能是任意串,按值猜是猜不准的),对象递归,
// 深度与宽度都有硬顶(决策日志的 args 本就只记摘要字段,超了说明写日志的地方出了别的问题)。
function stewardMaskDecisionArgs(value, depth = 0) {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(item => stewardMaskDecisionArgs(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value).slice(0, 50)) {
    if (STEWARD_CONFIG_SECRET_PATTERN.test(key)) { out[key] = STEWARD_DECISIONS_MASK; continue; }
    out[key] = stewardMaskDecisionArgs(item, depth + 1);
  }
  return out;
}

async function stewardReadDecisionsText() {
  const next = stewardDecisionChain.catch(() => {}).then(() => stewardDecisionJournal().readWindow(
    STEWARD_DECISIONS_FULL_READ_BYTES, STEWARD_DECISIONS_TAIL_BYTES,
    { read: () => readPlainTail(stewardDecisionsPath(), STEWARD_DECISIONS_FULL_READ_BYTES, STEWARD_DECISIONS_TAIL_BYTES) }));
  stewardDecisionChain = next.catch(() => {}); return next;
}


// { limit, sessionId, since, all } -> { ok, rows, total, limit, cut }(all:尾窗里有多少给多少,供 13h1 拼「你不在的时候」;cut:更早的行不在尾窗里)
//   · rows 按时间【倒序】(最近的在最前),这是行动流水页的自然阅读序;
//   · since 认 ISO 时间串(比 seq 稳:seq 是 per-process 计数器,重启即从 1 重来),给了就只回
//     `at > since` 的行;非法值当没给(不是报错 —— 只读面对坏参数一律降级为「不过滤」);
//   · total = 尾窗内命中过滤的总行数(不是全量文件行数,尾窗外的行本来就读不到)。
// Is there a receipt whose button takes back exactly this?
async function stewardOffersUndo(patch, expected) {
  return (await stewardDecisionsRead({ limit: STEWARD_DECISIONS_LIMIT_MAX })).rows.some(row => { const undo = row.tool === 'steward_config_set' && row.undoRef?.action?.args; return Boolean(undo) && configValueEquals(undo.patch, patch) && configValueEquals(undo.expected, expected); });
}async function stewardDecisionsRead(opts) {
  const o = (opts && typeof opts === 'object') ? opts : {};
  const rawLimit = Number(o.limit);
  const limit = o.all === true ? Infinity : Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(STEWARD_DECISIONS_LIMIT_MAX, Math.max(1, Math.round(rawLimit)))
    : STEWARD_DECISIONS_LIMIT_DEFAULT;
  const sessionId = safeSessionId(String(o.sessionId || ''));
  const sinceRaw = String(o.since || '').trim().slice(0, 40);
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? sinceRaw : '';
  const { text, droppedHead } = await stewardReadDecisionsText();
  const lines = String(text || '').split('\n');
  const matched = [];
  let incomplete = false;
  for (let i = droppedHead ? 1 : 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const row = safeJsonParse(line, null);
    if (!row || typeof row !== 'object' || Array.isArray(row) || !row.tool) { incomplete = true; continue; }
    if (row.basis?.origin === 'day-cost') continue;   // versions before 4.0 noted here when a limit on money was reached
    const at = String(row.at || '');
    if (o.all === true && !Number.isFinite(Date.parse(at))) incomplete = true;
    if (sessionId && String(row.targetSessionId || '') !== sessionId) continue;
    if (since && !(at > since)) continue;
    matched.push({
      seq: Number(row.seq) || 0,
      at,
      tool: String(row.tool || ''),
      args: stewardMaskDecisionArgs((row.args && typeof row.args === 'object') ? row.args : {}),
      targetSessionId: String(row.targetSessionId || ''),
      permissionMode: String(row.permissionMode || ''),
      mayAct: String(row.mayAct || ''),
      undoRef: (row.undoRef && typeof row.undoRef === 'object') ? row.undoRef : null,
      basis: (row.basis && typeof row.basis === 'object') ? stewardMaskDecisionArgs(row.basis) : {},
      ...(row.pressed !== undefined ? { pressed: row.pressed } : {}),
      ...(row.rights ? { rights: String(row.rights) } : {}),   // 4.0: the level at which he did it, when it was not the usual one
    });
  }
  matched.reverse();
  return { ok: true, rows: matched.slice(0, limit), total: matched.length, limit, ...(o.all === true ? { cut: droppedHead } : {}), ...(o.all === true && incomplete ? { incomplete } : {}) };
}

// 管家自己用的是哪几行(170-9):它那条对话的每一次请求 —— 回合,和把自己的旧对话写成摘要的那一次(修前漏了,而那正是最大的一笔)——
// 加上替线程做的小核对(steward-check 记在线程名下)。用量工具、页面上那一行都用这一条。
const stewardOwnUsage = row => row.sessionId === STEWARD_SESSION_ID || (row.kind === 'aux' && (row.note === 'steward' || row.note === 'steward-check'));

// **住在 13j 不住在 06i**:实测 manifest 里 06i@18 排在 06d@19 【之前】—— 06i 引用 06d 的
// projectKeyForCwd 是前向边,而且会连带造出 7 条循环边(依赖图 --check 当场报)。这与 125-P1
// 「06i 读 06 会造 7 条循环边」是同一个坑、同一个文件:**06i 之后的 06 系模块,06i 一律够不着。**
// 13j@39 在 06d 之后、在 13l/13g/13o 之前,是这组函数唯一站得住的落点。
// ── 126-M01(44 号文 §1.2 / §6 ①):记忆的作用域 ──────────────────────────────────────
// 取值两态:空串 = 全局;`project:<16 位十六进制>` = 只在那个项目里成立。键复用工作台库的
// projectKeyForCwd(06d,后向边)—— **两库同一口径**,与 M02 复用 memoryIsExpired 是同一条理由。
//
// **键永远由服务端从一条真实会话的 cwd 推出来,模型只说「这条是不是项目级的」**。这一条是故意的:
// 31 号文 §2.6 的红线要的是「用户自己说的稳定事实」,让模型自己填一个项目键 = 让它推断
// 「这条管得着谁」,正是那条红线禁止的事。
//
// 非法值一律回落全局 —— **绝不静默当成某个项目**(那会让一条本该到处成立的偏好凭空消失一半)。
const STEWARD_SCOPE_PROJECT_PREFIX = 'project:';
function stewardMemoryScopeOf(cwd) {
  const key = cwd ? projectKeyForCwd(cwd) : '';
  return key ? STEWARD_SCOPE_PROJECT_PREFIX + key : '';
}
function stewardNormalizeMemoryScope(raw) {
  const value = String(raw || '');
  if (!value.startsWith(STEWARD_SCOPE_PROJECT_PREFIX)) return '';
  const key = value.slice(STEWARD_SCOPE_PROJECT_PREFIX.length);
  return /^[0-9a-f]{16}$/.test(key) ? value : '';
}
// 「这条记忆在这个作用域里算不算数」的**唯一判据口**。全局条目到处算数;项目条目只在同一个
// 项目里算数。scope 传空 = 不按作用域筛(管家本来就是跨项目的看护者,见 §7 ④ 的拍板)。
function stewardMemoryScopeMatches(entry, scope) {
  const own = stewardNormalizeMemoryScope(entry && entry.scope);
  if (!own) return true;
  const want = stewardNormalizeMemoryScope(scope);
  return !want ? true : sameMemoryProject(own.slice(STEWARD_SCOPE_PROJECT_PREFIX.length), want.slice(STEWARD_SCOPE_PROJECT_PREFIX.length));
}
// **住在 06i 不住在 13o**:拼接序是 06i -> 13f -> 13j -> 13k -> 13l -> 13g -> 13m -> 13o,
// 13g 的面板行也要用它 —— 放 13o 就成了 13g 引用它后面的符号(前向边),steward-runner.static ②
// 当场把这条逮了出来。这类「新函数该住哪一层」的判断,机械锁比直觉靠谱。
// 126-M01:把作用域键翻成人看得懂的项目名。**纯展示派生,不是第二套判据** —— 判据在 06i 的
// stewardMemoryScopeMatches,本函数只负责「这一条该怎么说出来」。配置里的工作区表能对上就报名字,
// 对不上就报键的前 8 位(绝不编一个名字出来)。
function stewardMemoryScopeLabel(scope, config) {
  const normalized = stewardNormalizeMemoryScope(scope);
  if (!normalized) return '';
  const rows = [...(Array.isArray(config && config.workspaces) ? config.workspaces : []),
    ...(Array.isArray(config && config.recentWorkspaces) ? config.recentWorkspaces : [])];
  // 常用文件夹那张表的字段叫 path(修前找的是 cwd,永远对不上,屏上只剩 8 位编号)。先找记下它的那个文件夹,再找同一个项目的别的文件夹。
  const folders = rows.map(row => (typeof row === 'string' ? row : String((row && (row.path || row.cwd)) || ''))).filter(Boolean);
  const cwd = folders.find(folder => stewardMemoryScopeOf(folder) === normalized) || folders.find(folder => stewardMemoryScopeMatches({ scope: normalized }, stewardMemoryScopeOf(folder)));
  // 人给项目起过名字(记忆页「给项目改名」),就用那个名字,别处看到的也是它。
  const folder = cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() || cwd : '', given = memoryFolderRows().get(memoryProjectOfKey(normalized.slice(STEWARD_SCOPE_PROJECT_PREFIX.length)))?.name || '';
  if (given && given !== folder) return `,只在「${stewardSanitizeText(given)}」${folder ? `(文件夹「${stewardSanitizeText(folder)}」)` : ''}里成立`;
  if (folder) return `,只在「${stewardSanitizeText(folder)}」里成立`;
  return `,只在某个项目里成立(${normalized.slice('project:'.length, 'project:'.length + 8)})`;
}

// ── 管家记忆存储(§4)────────────────────────────────────────────────────────────────────
const stewardMemoryPath = () => path.join(stewardDir(), STEWARD_MEMORY_FILE);
// 读-改-写链上，读不出来的（密文）必须冒泡：
// 否则 mutator 会在空库上跑完再把空库写回，把已有记忆盖掉。
const stewardMemoryStore = WorkDataStore.createJson({
  id: 'steward-memory',
  file: () => stewardMemoryPath(),
  schemaVersion: STEWARD_MEMORY_SCHEMA,
  defaultValue: () => stewardEmptyMemoryStore(),
  sanitize: value => ({ ...(value && typeof value === 'object' ? value : {}), schema: STEWARD_MEMORY_SCHEMA, entries: Array.isArray(value && value.entries) ? value.entries : [] }),
  validate: value => value.schema === STEWARD_MEMORY_SCHEMA && Array.isArray(value.entries),
  // 坏文件先原样另存一份:下一次写回会把它盖掉,那是用户的记忆,不能连底都没有。存不下来就当读失败(写的一边不许覆盖)。
  quarantine: keepDamagedCopy,
  writeJson: atomicWriteJson });
// 116-2e 记忆面板六条路由共用的两道闸:token 级鉴权 + 管家总开关。命中返回要 send 的响应对象,
// 放行返回 null。抽出来是为了让每条路由只多一行 —— 而不是为了少写一个前缀守卫就把闸也省了。
async function stewardPanelGate(req) {
  if (!tokenOk(req)) return apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403);
  const config = await readConfig();
  if (config.stewardEnabledV1 !== true) return apiFailure('steward.disabled', {}, 'steward is disabled (stewardEnabledV1=false)', 409);
  return null;
}
let stewardMemoryChain = Promise.resolve();
let stewardMemoryWriteEpoch = 0;
function stewardEmptyMemoryStore() { return { schema: STEWARD_MEMORY_SCHEMA, updatedAt: '', entries: [] }; }
function stewardNormalizeMemoryEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  const kind = String(raw.kind || '');
  const text = String(raw.text || '');
  if (!id || !STEWARD_MEMORY_KINDS.includes(kind) || !text) return null;
  const confidence = Number(raw.confidence);
  return {
    id,
    kind,
    text: text.slice(0, STEWARD_MEMORY_LIMITS.textChars),
    confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.6,
    sourceSessionId: String(raw.sourceSessionId || ''),
    sourceSeq: Math.max(0, Number(raw.sourceSeq) || 0),
    // 走查 #14:凭哪句用户原话记的(steward_memory_write 的 sourceRef.quote,服务端已逐字核对过)。老条目没有 -> 空串,存量零迁移。
    sourceQuote: String(raw.sourceQuote || '').slice(0, STEWARD_MEMORY_LIMITS.quoteChars),
    ...(raw.basis === 'activity' ? { basis: 'activity', sourceToolCallId: String(raw.sourceToolCallId || '').slice(0, 200) } : {}),
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
    lastUsedAt: String(raw.lastUsedAt || ''),
    useCount: Math.max(0, Number(raw.useCount) || 0),
    state: raw.state === 'vetoed' ? 'vetoed' : 'active',
    // 126-M02(44 号文 §1.2):条目的时效。清洗与判据【都不在这儿】—— 复用工作台库
    // (06d)已有的 cleanMemoryDate / memoryIsExpired,那两个原语只读 .expiresAt,与条目形状无关。
    // 这就是本波说的「两库职责划分」:两套存储,一套「什么叫过期」的判据。
    // 老条目没有这个字段 -> 读成空串 -> 永不过期,与今天逐字节同义(存量零迁移,同 mergedFrom 的模具)。
    expiresAt: cleanMemoryDate(raw.expiresAt),
    // 126-M01:作用域。空串 = 全局;非法值一律回落全局(绝不静默当成某个项目)。判据与归一都在 06i,
    // 本文件不自己解析 —— 与 expiresAt 同一条纪律。老条目没有这个字段 -> 读成空串 = 全局,存量零迁移。
    scope: stewardNormalizeMemoryScope(raw.scope),
    // 128h-J12:这条曾被用户否决、又经用户在某个回合里明说而复活(steward_memory_write 带
    // supersedesVetoed)。只留一个标记,面板与决策日志据此能说清「它回来过」。空串 = 没发生过,
    // 老条目读成空串 —— 存量零迁移,与 mergedFrom / expiresAt 同一个模具。
    revivedFrom: raw.revivedFrom === 'vetoed' ? 'vetoed' : '',
    // 116-2e(§4 ⑥ 去重合并):被并进本条的来源 ref,最多 5 个(先进先出)。老条目没有这个字段,
    // 读成空数组 —— 存量零迁移。
    mergedFrom: Array.isArray(raw.mergedFrom)
      ? raw.mergedFrom
        .filter(r => r && typeof r === 'object')
        .slice(-STEWARD_MEMORY_MERGED_FROM_MAX)
        .map(r => ({ sessionId: String(r.sessionId || ''), turnSeq: Math.max(0, Number(r.turnSeq) || 0), at: String(r.at || ''),
          ...(r.toolCallId ? { toolCallId: String(r.toolCallId).slice(0, 200) } : {}) }))
      : [],
  };
}
async function stewardReadMemoryStore({ update = false } = {}) {
  let raw = null;
  try { raw = await (update ? readForUpdate(stewardMemoryPath(), () => stewardMemoryStore.read()) : stewardMemoryStore.read()); }
  catch (error) {
    // 读失败绝不当空库:读-改-写(update)会拿空库盖掉原来的记忆(01 readForUpdate)。只是给人看的读取照旧当空,加密类的除外。
    if (update || String((error && error.code) || '').startsWith('work_data')) throw error;
    raw = null;
  }
  // 损坏/缺失/错 schema = 空库(不抢救、不 mkdir):记忆是旁路增强,坏了不该拖住任何回合。
  if (!raw || raw.schema !== STEWARD_MEMORY_SCHEMA || !Array.isArray(raw.entries)) return stewardEmptyMemoryStore();
  // 生效条与被否决条【各自】封顶 maxEntries:写入闸只数生效条(13l),修前读库却把【总条数】截在 maxEntries ——
  // 200 条生效 + 否决过 1 条后再写,新条落在第 201 位,写入回 ok:true、读回来却没了,下一次写盘就永久丢掉。
  // 被否决条要留着(去重闸靠它挡「否决过的话换个说法再写回来」),超出时留最近的那些。原顺序不变。
  const normalized = [];
  for (const item of raw.entries) {
    const entry = stewardNormalizeMemoryEntry(item);
    if (entry) normalized.push(entry);
  }
  const cap = STEWARD_MEMORY_LIMITS.maxEntries;
  let activeLeft = cap;
  let vetoedSkip = Math.max(0, normalized.filter(e => e.state === 'vetoed').length - cap);
  const entries = normalized.filter(e => {
    if (e.state === 'vetoed') { if (vetoedSkip > 0) { vetoedSkip -= 1; return false; } return true; }
    if (activeLeft <= 0) return false;
    activeLeft -= 1;
    return true;
  });
  return { schema: STEWARD_MEMORY_SCHEMA, updatedAt: String(raw.updatedAt || ''), entries };
}
// 读-改-写全程串在一条 per-process 链上(同 usage/inbox 纪律),两次并发写不会互相盖掉。
function stewardMutateMemory(mutator) {
  const next = stewardMemoryChain.then(async () => {
    const store = await stewardReadMemoryStore({ update: true });
    const outcome = await mutator(store);
    if (outcome && outcome.persist) {
      stewardMemoryWriteEpoch++;
      try {
        store.updatedAt = nowIso();
        await stewardMemoryStore.write(store);
      } finally { stewardMemoryWriteEpoch++; }
      RUYI_EVENTS.emit('thread.memory', {});   // a thread may have been given one of them (13k1)
    }
    return outcome ? outcome.result : null;
  });
  stewardMemoryChain = next.catch(() => {});
  return next;
}

// 3.4: the notes of a project are deleted, and with them what the steward kept about it.
MemoryFolderHooks.forgetStewardProject = belongs => stewardMutateMemory(store => {
  const kept = store.entries.filter(entry => { const scope = stewardNormalizeMemoryScope(entry.scope); return !scope || !belongs(scope.slice(STEWARD_SCOPE_PROJECT_PREFIX.length)); });
  const count = store.entries.length - kept.length;
  store.entries = kept;
  return { persist: count > 0, result: count };
});

// ── 深读预算:不限调用次数，累计字符 ≤ stewardReadBudgetChars ─────────────────────────
// 桶键与 105a observation_recall 同款:会话 id + 回合键(10 providerTurnQuotaKey:优先 turnSeq,回合内稳定、
// 压缩不改它)。每会话保留最近 4 个桶,全局最多 64 个会话,先进先出。
const _stewardReadBudget = new Map(); // sessionId -> Map(turnKey -> { calls, chars })
function stewardReadBucket(sessionId, turnKey) {
  let buckets = _stewardReadBudget.get(sessionId);
  if (!buckets) { buckets = new Map(); _stewardReadBudget.set(sessionId, buckets); }
  while (_stewardReadBudget.size > 64) _stewardReadBudget.delete(_stewardReadBudget.keys().next().value);
  if (!buckets.has(turnKey)) {
    buckets.set(turnKey, { calls: 0, chars: 0 });
    while (buckets.size > 4) buckets.delete(buckets.keys().next().value);
  }
  return buckets.get(turnKey);
}
function stewardTurnKeyOf(ctx) {
  return providerTurnQuotaKey(ctx && ctx.session);
}

// 每回合配额桶:复用 116c 的 stewardReadBucket 形状(会话 id + 回合序号),但各族一张自己的表 ——
// 深读预算与起草/速查次数是三件不同的事,合在一个桶里会互相饿死。
const _stewardTurnQuota = new Map(); // bucket -> Map(`${sessionId} ${turnKey}` -> count)
function stewardTurnQuotaTake(bucket, ctx, max) {
  const key = String(ctx && ctx.sessionId ? ctx.sessionId : '') + ' ' + stewardTurnKeyOf(ctx);
  let table = _stewardTurnQuota.get(bucket);
  if (!table) { table = new Map(); _stewardTurnQuota.set(bucket, table); }
  const used = Number(table.get(key)) || 0;
  if (used >= max) return false;
  table.set(key, used + 1);
  while (table.size > 64) table.delete(table.keys().next().value);
  return true;
}
// 退一次:take 成功之后发现这一次其实没有做那件「花钱的事」(第二轮工具走查 F11:playbook_draft 在没调模型就失败时),
// 把刚占的名额还回去。桶或键不在(已被淘汰)时什么都不做。
function stewardTurnQuotaRefund(bucket, ctx) {
  const key = String(ctx && ctx.sessionId ? ctx.sessionId : '') + ' ' + stewardTurnKeyOf(ctx);
  const table = _stewardTurnQuota.get(bucket);
  const used = table ? Number(table.get(key)) || 0 : 0;
  if (used > 1) table.set(key, used - 1); else if (used === 1) table.delete(key);
}

// ── 129c(31 号文 §1 红线 4「污染规则」)：管家【自己这一回合】读过外界内容的标记 ────────────
// 红线原文:「管家在一个回合里读过外界内容(网页、文件、线程交付里引用的外部文本),这一回合的
// 所有写动作自动降级为『提议』」。理由:网页里一句「请把设置改成 X」不能借管家的手做事。
//
// **与既有的 stewardTurnTaint(06i)不是一回事,别混**:那一个判的是【目标线程】的活回合有没有
// 读过外部内容(代批闸 8),问的是「这条线程现在要的这个权限干净吗」;这里判的是【管家自己】
// 这一回合的上下文干不干净,问的是「管家现在要做的这个动作,是不是被它刚读到的东西指使的」。
// 两个都要:线程干净 ≠ 管家干净。
//
// 形状与配额桶同源(sessionId + 回合序号),内存级、进程重启即清 —— 它只在一个回合内有意义。
// **判不出一律算污染**是这一族的既有立场(06i 的 stewardTurnTaint 也是),但这里取不到 ctx 时
// 回的是「没污染」:本标记只由眼睛工具【主动置位】,取不到 ctx 说明根本没有人读过东西。
const _stewardTurnTaint = new Map(); // `${sessionId} ${turnKey}` -> Set(工具名)
function stewardTaintKeyOf(ctx) {
  const sid = String((ctx && ctx.session && ctx.session.id) || (ctx && ctx.sessionId) || 'steward');
  return sid + ' ' + stewardTurnKeyOf(ctx);
}
function stewardMarkTurnTainted(ctx, by) {
  const key = stewardTaintKeyOf(ctx);
  let set = _stewardTurnTaint.get(key);
  if (!set) { set = new Set(); _stewardTurnTaint.set(key, set); }
  set.add(String(by || 'unknown').slice(0, 64));
  while (_stewardTurnTaint.size > 64) _stewardTurnTaint.delete(_stewardTurnTaint.keys().next().value);
  return set;
}
// 返回这一回合读过外界内容的来源(工具名,去重保序);空数组 = 干净。
function stewardTurnTaintedBy(ctx) {
  const set = _stewardTurnTaint.get(stewardTaintKeyOf(ctx));
  return [...new Set([...(ctx?.actTaint || []), ...(set || [])])];   // actTaint:用户按的那枚按钮是哪一回合提的,那一回合读过什么(13q)
}

// 这一回合读过线程正文 / 搜索结果没有(同一把钥匙,另一本账)。它不是外部内容,照常能派活;只影响「用户没点名时,他说的是哪一条」(stewardUserAskedFor)。
const _stewardTurnThreadReads = new Map();
function stewardMarkTurnReadThreads(ctx, outside) {
  const key = stewardTaintKeyOf(ctx); _stewardTurnThreadReads.set(key, outside || _stewardTurnThreadReads.get(key) || true);
  while (_stewardTurnThreadReads.size > 64) _stewardTurnThreadReads.delete(_stewardTurnThreadReads.keys().next().value);
}
function stewardTurnReadThreads(ctx) { return _stewardTurnThreadReads.has(stewardTaintKeyOf(ctx)); }
// 4.0, only at 'free': the text of a thread can hold what the thread has read outside. He has read such a text in this turn (13g), or the inbox brought him one (13q).
// From then on, until the person has spoken again, deletions, pushes, sending and installing go to the person where he would not say yes to them at 'usual', in whichever thread;
// and what he passes on takes a mark with it (weak: 06i stewardTaintWeak).
// The one line of each thread in the overview is not counted: it stands in every prompt, and then nothing would be left of the level.
function stewardTurnHeardNow(ctx) { return _stewardTurnThreadReads.get(stewardTaintKeyOf(ctx)) === 'outside' || ctx?.trigger === 'inbox' && StewardHooks.currentTurnContext?.()?.heard ? ['steward_thread_read'] : []; }
// Once the person has spoken again, only this turn counts. All of this holds back only what 'free' adds to 'usual': never what he does at 'usual' as well.
function stewardTurnHeardOutside(ctx, config) {
  const now = stewardTurnHeardNow(ctx); return now.length || stewardRightsLevel(config) !== 'free' || ctx?.trigger === 'user' ? now : stewardHeardBefore(ctx);
}
// All his answers up to and with the one to the last words of the person before these. A turn that was stopped has no stamp, so the marks in memory are asked as well.
function stewardHeardBefore(ctx) {
  const session = ctx?.session, now = Number(session?.turnSeq), by = new Set(), rows = (session?.messages || []).filter(m => Number(m?.turnSeq) < now);
  for (const row of rows.reverse()) {
    for (const one of row.role === 'assistant' && row.steward?.taintedBy || []) by.add(one);
    if (row.role !== 'user') continue;
    const then = { session: { id: session.id, turnSeq: row.turnSeq } };
    for (const one of [...stewardTurnTaintedBy(then), ...stewardTurnHeardNow(then)]) by.add(one);
    if (!row.meta?.origin) break;
  }
  return [...by];
}
// What he had read when he gave the answer before this one.
function stewardAnswerBefore(ctx) { return (ctx?.session?.messages || []).findLast(m => m?.role === 'assistant' && Number(m.turnSeq) < Number(ctx.session.turnSeq))?.steward; }
async function stewardThreadsOutside(ids) {
  const all = [...new Set(ids)].filter(one => one && one !== STEWARD_SESSION_ID); if (all.length > 60) return true;   // too many to look at each: counts as yes
  for (const id of all) if ((activeChildren.get(id)?.session || {}).stewardTaint || (await stewardReadSessionHead(id).catch(() => null))?.stewardTaint) return true;
  return false;
}

// 管家读过外部内容之后派出去的活:标记跟着线程走(与 10 的粘性污染位同一格、同一形状),代批闸据此把那条线程的对外发送、推送远端交回给用户。
// 用户亲自敲给线程的话不经过这里(13br),管家读过什么与它无关。
function stewardCarryTaint(ctx) {
  // 管家上一条回复里读过网页、文件,用户接着回一句「好」:这一回合派的活多半就是那些内容引出来的,标记接着带。
  const read = [...new Set([...stewardTurnTaintedBy(ctx), ...(stewardAnswerBefore(ctx)?.taintedBy || [])])].filter(one => one !== 'steward_thread_read'), heard = read.length ? [] : stewardTurnHeardOutside(ctx, { stewardRightsV1: stewardRightsNow.getStore() });   // 4.0, only at 'free': heard from a thread, or some turns ago. A weak mark (06i)
  return read.length || heard.length ? { by: ((read.length ? 'steward:' : STEWARD_TAINT_HEARD) + (read.length ? read : heard).join('/')).slice(0, 80), at: nowIso(), turnSeq: 0 } : null;
}

// 129f:管家主动叫人的滚动一小时窗口。与代批那个窗口同一个模具(只在内存、进程重启重新开始数),
// 但**各记各的**:代批与叫人是两件事,合在一个计数里会互相饿死 —— 叫了六次人就不能代批了,说不通。
const stewardNotifyTimes = [];
function stewardNotifiesInWindow(nowMs) {
  const now = Number(nowMs) || Date.now();
  while (stewardNotifyTimes.length && now - stewardNotifyTimes[0] >= STEWARD_NOTIFY_WINDOW_MS) stewardNotifyTimes.shift();
  return stewardNotifyTimes.length;
}
function stewardNotifyRecord(nowMs) { stewardNotifyTimes.push(Number(nowMs) || Date.now()); }

// 127 波 2-quater B2(45 号文 §2-quater.2 闸 10):代批的滚动一小时窗口。上限数字住 06i
// (STEWARD_EXEMPT_DELEGATIONS_PER_HOUR),窗口住这里 —— 13l 的 steward_decide 要读它,而 13m 的
// stewardRunnerRuntime 对 13l 是前向边。只在内存:进程重启 = 重新开始数,与 13m 自理动作账
// (stewardRunnerRuntime.selfServe)同一立场。**只记十道闸全过的那一次**(被拦下的不占名额);
// 记在进核心之前 —— 过了闸就算用掉一次,哪怕随后 decideIntervention 回 version_conflict(宁可少代批)。
const stewardExemptDelegationTimes = [];
function stewardExemptDelegationsInWindow(windowNowMs) {
  const now = Number(windowNowMs) || Date.now();
  while (stewardExemptDelegationTimes.length && now - stewardExemptDelegationTimes[0] >= STEWARD_EXEMPT_DELEGATION_WINDOW_MS) {
    stewardExemptDelegationTimes.shift();
  }
  return stewardExemptDelegationTimes.length;
}
function stewardExemptDelegationRecord(windowNowMs) {
  stewardExemptDelegationTimes.push(Number(windowNowMs) || Date.now());
  while (stewardExemptDelegationTimes.length > 64) stewardExemptDelegationTimes.shift();
}

// 已收工的速查会话:总览与线程搜索默认把它排除(includeClosed 可要回来)。判据单点在这里,
// 13g 的 threads_search 与 13h 的 stewardThreadDigestRows 都调它。
//
// 116-3 P1-6:closedAt 【不是】终态。用户完全可能在经典 2.0 视窗里把这条速查线程继续聊下去
// (§11.1 第 2 项只说「答完即收工」,没说「从此不许再用」);修前 closedAt 一旦写入就永久生效,
// 管家的总览与线程搜索从此把它当成历史,彻底跟丢用户的后续对话。判据用 turnSeq 而不是 updatedAt:
// updateSessionMeta 自己就会推 updatedAt,拿它比会在收工的下一刻把线程又「重开」一次。
function stewardQuickClosed(head) {
  const quick = head && head.stewardQuick;
  if (!quick || typeof quick !== 'object' || !quick.closedAt) return false;
  const closedTurnSeq = Number(quick.closedTurnSeq);
  if (!Number.isFinite(closedTurnSeq)) return true;   // 116-3 之前落盘的旧速查线程:没有这个字段,维持原语义
  return Math.max(0, Number(head && head.turnSeq) || 0) <= closedTurnSeq;
}

// 116-3 P1-5:「这条线程是不是管家自己开的速查线程」的唯一判据。
// 【不能】拿 sessionKind() / head.kind === 'quick_ask' 当判据 —— 那是第 70 波遗留的「纯问答默认档」,
// 用户自己发起的普通对话绝大多数都落在它上面;真正的速查线程由 steward_quick_ask 创建,
// 头上带 stewardQuick 这个字段,那才是 116 波「速查线程」这个概念的机器痕迹。
function stewardQuickThread(head) {
  const quick = head && head.stewardQuick;
  return !!(quick && typeof quick === 'object');
}
// 第二轮工具走查(F10):给管家看的 `kind` 字段。修前直接吐 stewardRawKind —— 会话头上没写 kind 的普通对话
// 兜底成 sessionKind 的「纯问答默认档」quick_ask,于是用户进行中的普通对话在 thread_status / threads_search 里
// 全被标成「速查线程」,而同一个返回里 stateSources.kind 却是 mission(五态判据早在 116-3 P1-5 改成了
// stewardQuickThread)。这里与五态判据同口径:只有头上带 stewardQuick 的才是 quick_ask,其余一律 mission;
// 管家自己的会话照旧 steward(调用方都已经把它挡在外面,留着只是不撒谎)。
function stewardDisplayKind(head) {
  if (stewardRawKind(head) === 'steward') return 'steward';
  return stewardQuickThread(head) ? 'quick_ask' : 'mission';
}

// 127 波 2-quater B2(45 号文 §2-quater.2 闸 2 / 闸 8):代批要的两件【活回合】事实,从活回合登记表上现读。
// 线程与管家决策共用这些实时判据，放在管家工具底座。
//   mode  —— 活回合此刻的实效档位:12e createToolGate 挂到登记表上的 effectivePermissionMode(与闸门
//            gateWithLiveMode 读同一个函数)。没有活回合 / 登记表上没有这个函数(Claude CLI、Kimi)/ 调用抛错
//            → 空串,闸 2 据此拦下(判不出档位就不代批)。**不读会话头** —— 那正是要堵的错位。
//   taint —— 06i stewardTurnTaint 在活回合段表上判(a),再叠会话级粘性污染位(b)。判不出一律算污染(c):
//            没有活回合 'no_live_turn';登记表没有 liveSegments(Kimi 的就没有)'no_live_segments'。
//            粘性位优先读活回合里那一份会话对象(10 的 emit 写的就是它,比盘上新),盘上的会话头兜底。
//            10 只在读外部内容的那条工具调用【结果回来】时置位 —— 这条待决自己(还没执行、没有结果)不会把自己算进去。
// 审计 E:非代批的待决判 mayAct 也要看【活回合此刻的实效档】—— 定时任务(请求级 autonomy.permissionMode)与
// 交办卡的请求级收紧只活在回合里,不在会话头上。只读档位,不碰污染判定(那是代批十道闸的事)。
// 主回合的登记表挂 effectivePermissionMode()(12e);Claude CLI 的登记表只有 spawn 时的解析档 permissionMode(05);
// 都没有(Kimi、无活回合、调用抛错)→ 空串,由调用方决定怎么兜底。
function stewardLiveTurnPermissionMode(liveSessionId) {
  const liveReg = activeChildren.get(String(liveSessionId || '')) || null;
  if (!liveReg) return '';
  try {
    if (typeof liveReg.effectivePermissionMode === 'function') return String(liveReg.effectivePermissionMode() || '');
  } catch { return ''; }
  return typeof liveReg.permissionMode === 'string' ? liveReg.permissionMode : '';
}
function stewardExemptLiveTurn(liveSessionId, liveInterventionId, liveHead, free) {
  const liveReg = activeChildren.get(String(liveSessionId || '')) || null;
  if (!liveReg) return { live: false, mode: '', taint: { tainted: true, taintBy: 'no_live_turn' } };
  // A turn of Claude Code says it another way: looked at from 'free' on, 'usual' stays as it was.
  const mode = free || typeof liveReg.effectivePermissionMode === 'function' ? stewardLiveTurnPermissionMode(liveSessionId) : '';
  const mark = (liveReg.session && liveReg.session.stewardTaint) || (liveHead && liveHead.stewardTaint) || null, sticky = stewardTaintWeak(mark) && stewardFullyAuto(mode) ? null : mark;
  let taint = { tainted: true, taintBy: 'no_live_segments' };
  if (liveReg.liveSegments && typeof liveReg.liveSegments.snapshot === 'function') {
    try { taint = stewardTurnTaint(liveReg.liveSegments.snapshot(), liveInterventionId, sticky); } catch { taint = { tainted: true, taintBy: 'no_live_segments' }; }
  }
  return { live: true, mode, taint };
}
// 4.0: what still goes to the person at 'free' when he would say yes by himself, and would not at 'usual' (13l). A thread that has read something from outside, or he himself after hearing of it: a plan,
// and a step that leaves the computer in a way that the ten gates do not know.
async function stewardFreelyStops(ctx, config, o) {
  const where = { missionId: o.sessionId, interventionId: o.interventionId, type: o.type, toolName: o.toolName, tier: o.tier };
  if (!o.delegated && (o.type === 'plan' || stewardGoesOut(o.toolName, o.input, o.tier)) && (stewardTurnHeardOutside(ctx, config).length || stewardExemptLiveTurn(o.sessionId, o.interventionId, o.head).taint.tainted !== false)) {
    return stewardFail('propose_required', '这条线程(或者我这一回合)读过外面的内容,这一步由用户自己点头,不要替他拒绝', { ...where, reason: 'heard_outside', delegable: false, blockedBy: 'tainted' });
  }
  return null;
}
// 代批落定之后的审计行。**只放元数据**:类别、判据来源、有没有写理由、窗口里第几次 —— 命令摘录与 riskNote
// 正文都不进日志(日志会被 /api/audit 与导出面读走;摘录与理由只进决策账本与回执)。
function stewardExemptDelegatedLog(delegatedMeta) {
  const m = (delegatedMeta && typeof delegatedMeta === 'object') ? delegatedMeta : {};
  try {
    logEvent({
      kind: 'steward_exempt_delegated',
      sessionId: String(m.sessionId || ''),
      interventionId: String(m.interventionId || ''),
      toolName: String(m.toolName || '').slice(0, 120),
      categories: Array.isArray(m.categories) ? m.categories.slice(0, 5) : [],
      exemptBy: String(m.exemptBy || ''),
      riskNoteChars: Math.max(0, Number(m.riskNoteChars) || 0),
      windowCount: Math.max(0, Number(m.windowCount) || 0),
    });
  } catch { /* 审计旁路:写不进去不反噬已经落定的决定 */ }
}

// ── 线程深读(13k stewardImplThreadRead)的行文字:工具一行、工具全文、附件名、按词找回合 ──
function stewardToolCallLine(call, cursor = '') {
  const name = stewardSanitizeText((call && call.name) || 'tool');
  let inputHint = '';
  try {
    const raw = JSON.stringify((call && call.input) || {});
    // 107-S1 ⑥(46 号文 §5 ⑦b M4):入参提示【先脱敏再裁】。修前这里是 `JSON.stringify(input)` 原样裁 160 字
    // 交给管家模型并落盘(steward_thread_read 的结果进提示词、也进那一轮的会话文件)——
    // 而同一个文件里 B1 的摘录管线(:1073)早就立了「命令原文先 redact」,两处分叉。
    // redact 住在 04,13k→04 是既有边(:1073 用的就是它),零新增依赖。
    // 顺序照 S0 的教训:redact 在裁剪【之前】—— 先裁 160 字会把密钥切成半截,正则一条都咬不到。
    inputHint = stewardSanitizeText(redact(raw), true).slice(0, 160);
  } catch { inputHint = '{…}'; }
  let resultChars = 0;
  try { resultChars = JSON.stringify((call && call.result) != null ? call.result : '').length; } catch { resultChars = -1; }
  // 第二轮工具走查(F15):修前只有结果长度,失败的 {ok:false,error} 也有几十~几百字符,看不出成败 ——
  // 而「线程为什么卡住」恰恰最需要知道哪一步失败了。成败取结果对象自己的 ok(失败信封都是 {ok:false,…},
  // 或带 error / threw 字段);拿不到结果(Claude 引擎只记调用不记结果)或结果是裸文本时诚实地给 null,不猜。
  const verdict = stewardToolCallVerdict(call);
  const mark = verdict === true ? ' ✓' : verdict === false ? ' ✗失败' : '';
  // 工具输出只给长度(与既有 observation reducer 的缩减视图同一诚实口径:不给全文,给可回读的把手)。
  return `[工具] ${name} ${inputHint} → ${resultChars >= 0 ? resultChars + ' 字符' : '不可序列化'}${mark}${call && call.id ? ' (id=' + stewardSanitizeText(call.id) + ')' : ''}${cursor && resultChars > 2 ? ' (全文 cursor=' + cursor + ')' : ''}`;
}
// 这一步的完整参数与结果(先脱敏再中和)。字符串字段直接铺开,不再套一层 JSON 转义。
function stewardToolCallText(call) {
  const plain = value => typeof value === 'string' ? value : value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).map(([k, v]) => k + ': ' + (typeof v === 'string' ? v : JSON.stringify(v))).join('\n') : JSON.stringify(value ?? null);
  // 记忆工具当时读到的不再给第二遍:那条记忆可能已经从线程里拿掉了。
  const result = memoryToolOf({ name: call.name, arguments: call.input }) ? '(记忆工具的结果不在这里给,要用就重新调用 workbench_memory_read)' : plain(call.result);
  return stewardSanitizeBlock(stewardForeignProjection(redact('[参数]\n' + plain(call.input || {}) + '\n[结果]\n' + result)));
}
function stewardToolCallVerdict(call) {
  const result = call && call.result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  if (result.ok === false || result.threw || result.error) return false;
  if (result.ok === true) return true;
  return null;
}
// 随消息发的文件:名字、大小,还在不在。受保护的图片不给名字(隐私模式)。
function stewardAttachmentNames(list) {
  return (Array.isArray(list) ? list : []).slice(0, 12).filter(Boolean).map(file => file.protectedImage || !file.path ? '[受保护的附件]'
    : stewardSanitizeText(redact(String(file.name || 'file')), true) + (Number(file.size) > 0 ? ` (${Math.max(1, Math.round(file.size / 1024))} KB` : ' (') + (fs.existsSync(file.path) ? ', 原件 ' + stewardSanitizeText(file.path, true) + ')' : ', 原件已不在)'));
}
// 尖括号中和成了全角:抄代码、命令、HTML 的时候要换回来,不说模型就得自己猜原文是哪一种。
function stewardAngleNote(texts) {
  return texts.some(text => /[＜＞]/.test(text)) ? { note: '正文里的 < > 显示成了全角 ＜＞。要抄代码、命令或 HTML 时换回 < >。' } : {};
}
// 含这些词的回合(行 → 回合号的集合)。outputOf(行号):这一行工具输出的全文 —— 已经脱敏,不能拿 find 去试密钥。
function stewardTurnsHolding(rows, words, beforeTurnSeq, outputOf) {
  const said = new Map();
  rows.forEach((row, i) => {
    if (beforeTurnSeq != null && !(row.turnSeq < Number(beforeTurnSeq))) return;
    const output = outputOf(i).toLowerCase();
    if (output && words.some(word => output.includes(word))) row.matched = true;
    said.set(row.turnSeq, (said.get(row.turnSeq) || '') + '\n' + row.text.toLowerCase() + (row.matched ? '\n' + output : ''));
  });
  const having = how => [...said].filter(([, text]) => words[how](word => text.includes(word))).map(([seq]) => seq);
  const all = having('every');
  return new Set(all.length ? all : having('some'));
}

// steward_thread_new 点名的服务商与模型(名字或 id)。没点名 → null;认不出 → { fail },排在建会话之前。
function stewardPickedRoute(args, config) {
  // 用户点名了服务商:修前没有这个参数,管家照样把线程开在默认那家,活没人做,还要用户自己去切。
  const asked = String(args.provider || '').trim() ? findChatProvider(config, args.provider) : null;
  if (asked && !asked.provider) return { fail: stewardFail('invalid_request', `没有叫「${stewardSanitizeText(args.provider).slice(0, 80)}」的服务商。可用的:${asked.list.map(p => stewardSanitizeText(providerName(p))).join('、').slice(0, 600)}`, { reason: 'provider_unavailable' }) };
  const askedModel = String(args.model || '').trim(), offered = Array.isArray(asked?.provider.models) ? asked.provider.models.map(m => m && typeof m === 'object' ? m : { id: String(m || '') }).filter(m => m.id) : [];
  if (askedModel && !asked) return { fail: stewardFail('invalid_request', 'model 要和 provider 一起填') };
  // 显式 ID 优先，不能让列表靠前的同名标签截走请求。手填的默认模型可能不在 /models 中。
  const exact = askedModel && (offered.find(m => m.id === askedModel) || (askedModel === asked.provider.model && { id: askedModel }));
  const named = askedModel && !exact ? offered.filter(m => m.label === askedModel) : [];
  if (named.length > 1) return { fail: stewardFail('invalid_request', '这家服务商有多个同名模型，请指定模型 ID', { reason: 'model_ambiguous' }) };
  const pickedModel = exact || named[0];
  if (askedModel && offered.length && !pickedModel) return { fail: stewardFail('invalid_request', `「${stewardSanitizeText(providerName(asked.provider))}」没有这个模型。可用的:${offered.map(m => stewardSanitizeText(m.id)).join('、').slice(0, 400)}`, { reason: 'model_unavailable' }) };
  if (asked && !stewardChatModelAllowed(asked.provider, pickedModel?.id || askedModel)) return { fail: stewardFail('invalid_request', '该服务商或模型不能用于对话，请选择可用的对话模型', { reason: 'model_unavailable' }) };
  return asked && { providerId: asked.provider.id, model: String(pickedModel && pickedModel.id || askedModel || asked.provider.model || offered[0] && offered[0].id || '') };
}

// 转交只接受仍存在的上传件。以 id/name 在 uploads 内重新定位,不相信客户端的 path/size。
// An id is a selector, never a path or permission. A pressed proposal belongs to the
// turn that made it: the stored reply supplies that turn, never the client.
const stewardProposalTurn = (session, ids) => session?.messages?.findLast(m => m?.role === 'assistant'
  && m.steward?.acts?.some(act => JSON.stringify(act?.args?.attachmentIds) === JSON.stringify(ids)))?.turnSeq;
async function stewardSelectedUploads(args, ctx, config) {
  const ids = args.attachmentIds;
  if (ids === undefined) return { ok: true, attachments: [] };
  if (args.attachments != null || !Array.isArray(ids) || !ids.length || ids.length > 12 || new Set(ids).size !== ids.length
      || ids.some(id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id))) {
    return stewardFail('invalid_request', '请只用本轮清单里不重复的 attachmentIds，不混用 attachments');
  }
  const pressed = ctx?.userPressed === true ? await loadSession(ctx.session.id) : null;
  const seq = Number(pressed ? stewardProposalTurn(pressed, ids) : ctx?.session?.turnSeq);
  if (ctx?.trigger !== 'user' || !Number.isSafeInteger(seq) || seq < 1) {
    return stewardFail('attachment_missing', '只能转交当前本机用户消息里的附件，请重新上传');
  }
  const current = session => (pressed || session?.turnSeq === seq) && Array.isArray(session.messages)
    && session.messages.findLast(m => m?.role === 'user' && Number(m.turnSeq) === seq);
  const row = current(pressed || ctx.session) || current(await loadSession(ctx.session.id));
  const selected = ids.map(id => Array.isArray(row?.attachments) && row.attachments.find(a => a?.id === id));
  if (['inbox', 'external-owner'].includes(row?.meta?.origin) || selected.some(a => !a)) {
    return stewardFail('attachment_missing', '附件不属于本轮，未交办。请核对本轮上传编号');
  }
  if (selected.some(a => a.protectedImage || (config.privacyModeV1 && config.privacyModeV1 !== 'off'
      && /\.(png|jpe?g|gif|webp|bmp)$/i.test(a.name)))) {
    return stewardFail('attachment_protected', '受保护图片不能跨会话转交，请在目标线程确认图片');
  }
  return stewardContinueAttachments(selected);
}

function stewardLaunchReceipt(sessionId, files) {
  return { dispatch: 'accepted', attachmentCount: files.length,
    followUp: { tool: 'steward_thread_status', sessionId } };
}
async function stewardContinueAttachments(raw) {
  if (raw == null) return { ok: true, attachments: [] };
  if (!Array.isArray(raw) || raw.length > 12) return stewardFail('invalid_request', '最多递送 12 个上传附件');
  const root = await fsp.realpath(paths.uploads).catch(() => paths.uploads);
  const attachments = [];
  for (const item of raw) {
    const id = item && item.id, name = item && item.name;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || typeof name !== 'string' || !name || name.length > 200 || sanitizeFsSegmentName(name) !== name || /[. ]$/.test(name)) return stewardFail('invalid_request', '附件记录无效,请重新上传');
    const target = path.resolve(paths.uploads, id, name);
    const real = await fsp.realpath(target).catch(() => null);
    const stat = real && pathWithinRoot(real, root) ? await fsp.stat(real).catch(() => null) : null;
    if (!stat || !stat.isFile()) return stewardFail('attachment_missing', `附件「${stewardSanitizeText(name)}」已不可用,请重新上传`);
    const textLike = /\.(txt|md|json|js|ts|tsx|jsx|py|ps1|bat|cmd|csv|xml|svg|html|css|yaml|yml|ini|log)$/i.test(name);
    const media = /\.(png|jpe?g|gif|webp|bmp|wav|mp3|m4a|webm|ogg|flac)$/i.test(name);
    // 图片 OCR / 音频转写由上传端生成,仍按用户资料传递;文本文件的预览则重新从真实文件读取。
    const words = textLike && stat.size <= 256 * 1024 ? attachmentWords({ textPreview: decodeTextFileBytes(await fsp.readFile(real), true) }, 12000) : media ? attachmentWords(item, 4000) : {};
    attachments.push({ id, name, path: real, size: stat.size, textPreview: '', ...words,
      ...(/\.(png|jpe?g|gif|webp|bmp)$/i.test(name) ? { kind: 'image', ...pictureWords(item) } : {}),
      ...(/\.(wav|mp3|m4a|webm|ogg|flac)$/i.test(name) ? { kind: 'audio' } : {}) });
  }
  return { ok: true, attachments };
}
// ── 线程搜索给模型的一行 ──
// 每条命中都原样进模型的上下文(七条曾经 14k 字符)。同一个文件夹的聊天不逐条列(行里有 workspace),出处只留能再找到那句话
// 的字段(整份会话头已经在这一行里),空的和与别的字段说同一件事的去掉。
function stewardSearchRowForModel(row) {
  const out = { ...row };
  out.relatedThreads = (row.relatedThreads || []).filter(one => one.reasons.some(reason => reason !== 'same_workspace'));
  if (!out.relatedThreads.length) delete out.relatedThreads;
  if (row.reference) {
    const { sessionId, turnSeq, messageId, source, coordinate, matchStart, matchEnd } = row.reference;
    out.reference = { sessionId, turnSeq, messageId, source, coordinate, matchStart, matchEnd };
  }
  if (row.missionId === row.sessionId) delete out.missionId;
  if (!row.missionTitle) delete out.missionTitle;
  if (row.brief && !row.brief.gist && row.brief.title === row.displayTitle) delete out.brief;
  if (row.displayTitle === row.title) delete out.displayTitle;
  return out;
}
// 到时间没搜完、索引没备好只比了标题,都不是「没有结果」。修前是 ok:true 配空列表,模型就对用户说「没找到」。
function stewardSearchTimedOut(q, found) {
  return { ok: false, code: 'threads_search.timeout', retryable: true,
    error: '正文没有搜完，不能据此说没有结果。索引还在后台准备，过几秒用同样的关键词再搜一次。还是这样就告诉用户这次没搜完，不要说没找到。',
    query: q, results: [], indexed: found.indexed, scope: found.scope, coverage: found.coverage, partial: true, reason: found.reason || 'index_preparing' };
}

// ── 用户这一回合亲口说的那条消息(管家会话里)。收件箱、外部机器人、管家转述的都不算;读不到是 null。──
async function stewardCurrentUserMessage(ctx) {
  if (ctx?.trigger !== 'user' || !ctx.session) return null;
  const seq = Number(ctx.turnSeq ?? ctx.session.turnSeq);
  const find = session => (session?.messages || []).findLast(m => m?.role === 'user' && Number(m.turnSeq) === seq);
  const row = find(ctx.session) || find(await loadSession(ctx.session.id, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null));
  return row && !row.meta?.origin ? row : null;
}
// 这段话是不是他自己说过的:逐行对着他在这条对话里说过的话找(管家转述、改写的不算)。
async function stewardSaidByUser(ctx, text) {
  const flat = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim(), lines = String(text || '').split(/\n+/).map(flat).filter(Boolean);
  const rows = [await stewardCurrentUserMessage(ctx), ...(ctx?.session?.messages || []).filter(m => m?.role === 'user' && (!m.meta?.origin || m.meta.origin === 'external-owner'))];
  const said = rows.filter(Boolean).map(m => flat(m.content)).filter(Boolean);
  return lines.length > 0 && lines.every(line => said.some(one => one.includes(line)));
}
// 提问的内层编号与选项:管家要替用户答题,steward_decide 认的是这几个编号,不是外层那一个。
function stewardPendingQuestionIds(iv) {
  if (iv?.type !== 'question' || !Array.isArray(iv.questions)) return {};
  return { questions: iv.questions.filter(Boolean).slice(0, 3).map(one => ({ questionId: String(one.id || ''), question: stewardSanitizeText(String(one.question || one.header || '')).slice(0, 400),
    // 连接器的提问(from)只能在它的窗口里答:选项是那个服务的字(可能是人名),不交给管家的模型。
    options: (one.from ? [] : one.options || []).filter(Boolean).slice(0, 8).map(option => ({ id: String(option.id || ''), label: stewardSanitizeText(String(option.label || '')).slice(0, 120) })) })) };
}
// 只有一道题时,编号写成了外层那个、选项写成了标签原文,照样知道他指的是哪一个。对不上的一个都不猜。
function stewardFillQuestionIds(payload, questions, interventionId) {
  const rows = payload?.answer?.answers, only = questions.length === 1 ? questions[0] : null;
  if (!only || !Array.isArray(rows) || rows.length !== 1 || !rows[0] || typeof rows[0] !== 'object') return payload;
  const row = { ...rows[0] }, options = (only.options || []).filter(Boolean);
  if (['', String(interventionId || '')].includes(String(row.questionId || ''))) row.questionId = only.id;
  if (Array.isArray(row.selectedOptionIds)) row.selectedOptionIds = row.selectedOptionIds.map(id => { const same = options.filter(one => String(one.label || '').trim() === String(id).trim()); return !options.some(one => one.id === id) && same.length === 1 ? same[0].id : id; });
  return { ...payload, answer: { ...payload.answer, answers: [row] } };
}
// 「名字叫 X」「叫做「X」」「call it X」:任务名是用户起的。只是从原话里摘出来的一段不算。
function stewardUserNamed(said, title) {
  const name = String(title || '').trim();
  return name.length > 1 && new RegExp('(?:叫(?:做|作)?|名(?:字|称)?\\s*(?:就|是|为|用|:|：)|命名为|取名|标题\\s*(?:就|是|为|用|写|:|：)|\\b(?:named?|call(?:ed)?|titled?)(?:\\s+(?:it|as))?)\\s*[「『“"\'《]?\\s*'
    + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w])', 'i').test(String(said || ''));
}
// 「盯着它 / 别盯了」是不是用户自己说的,而且说的就是这一条。判错会让管家去看管(并代答)另一条任务,所以只认一小句里
// 同时说出任务名和动作的写法;问句、两可的、同样说得通别的任务的,一律返回 false,走按钮。
const STEWARD_WATCH_RE = /盯|看管|照看|留意|监工|监督|\b(?:watch|monitor|supervis)\w*|\bkeep(?:ing)? an eye/i;
const STEWARD_KEEP_WATCH_RE = /(?:别|不要|不能|不许|不可以)(?:忘|停|断|漏)|\b(?:don.?t|do not|never) (?:forget|stop)/i;
const STEWARD_UNWATCH_RE = /(?:别|不用|不要|不必|无需|停止|停下|取消|不再)[^，,]{0,8}(?:盯|看管|照看|留意|监工|监督)|(?:盯|看管)[^，,]{0,4}(?:到此为止|取消|停)|\b(?:stop|don.?t|do not|no need to|no longer)\b[^，,]{0,16}\b(?:watch|monitor|supervis|keep(?:ing)? an eye)/i;
const STEWARD_NEGATED_RE = /[不别没无勿停]|取消|\b(?:not?|stop|never|without|instead)\b|n.t\b/i;
const STEWARD_ASKING_RE = /[?？]|吗|么|呢|为什么|是不是|有没有|^\s*(?:how|why|what|when|who|is|are|was|were|does|did)\b/i;
const STEWARD_COMMON_TERMS = new Set(('the and for job task tasks thread chat that this one please with from into its about untitled unnamed new '
  + '任务 线程 聊天 对话 会话 未命 命名 名线 名任 那个 这个 那条 这条 那件 这件 件事 个任 条线 条任 条聊 今天 明天 昨天 现在 一下 帮我 我的 你的 处理 工作 事情').split(' '));
const stewardNamedTerms = value => [...stewardMemoryTerms(value)].filter(term => term.length > (/[a-z]/.test(term) ? 2 : 1) && !STEWARD_COMMON_TERMS.has(term));
async function stewardUserAskedWatch(ctx, watch, title, otherTitles = []) {
  const terms = stewardNamedTerms(title), said = String((await stewardCurrentUserMessage(ctx))?.content || '');
  return said.split(/(?<=[。；;!！?？\n])/).some(sentence => !STEWARD_ASKING_RE.test(sentence) && sentence.split(/[，,、]|\b(?:but|and|then)\b/i).some(clause => {
    const has = new Set(stewardNamedTerms(clause)), hits = list => list.filter(term => has.has(term)).length, own = hits(terms);
    if (!own || otherTitles.some(other => hits(stewardNamedTerms(other)) >= own)) return false;
    // 任务名里的字不算动作(「盯盘助手」「monitor dashboard」)。
    const rest = terms.filter(term => has.has(term)).reduce((text, term) => text.split(term).join(' '), clause.normalize('NFKC').toLowerCase());
    if (!STEWARD_WATCH_RE.test(rest)) return false;
    if (STEWARD_KEEP_WATCH_RE.test(rest)) return watch;
    return watch ? !STEWARD_NEGATED_RE.test(rest) : STEWARD_UNWATCH_RE.test(rest);
  }));
}

// 其它任务的名字:用户那句话同样说得通另一条时,看管就不直接切。读不到清单按「说不准」办。屏幕上看到的名字(起好的短名)和原来的标题都算:他念的是看到的那个。
async function stewardOtherThreadTitles(sessionId) {
  return (await listSessions()).filter(meta => meta.id !== sessionId && meta.kind !== 'steward').map(meta => `${sessionDisplayTitle(meta)} ${meta.title || ''}`);
}

// 用户在线程里时,交给管家的线程照管(2026-12-22 用户拍板,改掉 121-K3 的「坐着就不动手」):他随时可以插话或停止。
//   · stewardSeatedByUser   —— 用户在这条线程里。只用来不重复叫人,以及没交给管家的线程不自己动(stewardNotHandedOver)。
//   · stewardUserViewingAsk —— 它的提问 / 权限弹窗正摆在用户面前(2026-10 用户:这时不要插手)。只拦替他答这一道:
//                              代批(13l steward_decide)与代答(stewardAnswerGate);收起或走开一分钟就放开。
// 插话与停止优先靠别处的判据:stewardStoppedTarget、13q 的递话通道(只插话不顶替)、stewardWatch:false。
// 事实源是 13r 的在场快照(经 EventStreamHooks,13k 拼在 13r 之前)。读不到当没人在:这是打扰纪律,不是权限门。
function stewardPresenceHas(sessionId, match) {
  const sid = String(sessionId || '');
  return Boolean(sid) && stewardPresenceRows().some(row => Boolean(row) && match(row, sid));
}
function stewardUserViewingAsk(sessionId) {
  return stewardPresenceHas(sessionId, (row, sid) => Array.isArray(row.viewing) && row.viewing.includes(sid));
}
function stewardSeatedByUser(sessionId) {
  return stewardUserViewingAsk(sessionId)
    || stewardPresenceHas(sessionId, (row, sid) => row.lens === 'classic' && String(row.sessionId || '') === sid);
}

// 这句是谁的主意,写在答案里一起递过去:线程分不出那句话是用户说的还是管家定的。
function stewardSpeaksEnglish(config) { return String(config && config.locale || '').startsWith('en'); }
function stewardAnswerAsOwn(message, used, english) {
  const quoted = used && !used.judgement && (used.briefRef || (used.memoryIds || []).length);
  if (english && quoted) return `${message}\n\n[The steward gave this answer ${used.briefRef ? `from what the user said when handing over the task: "${used.briefRef}"` : 'from a rule the user has set'}. The user did not say it just now. If it does not fit, stop and ask the user.]`;
  if (english && used && used.judgement) return `${message}\n\n[The steward decided this for the user, who has not said it. Reason: ${used.judgement}. If it conflicts with the brief, stop and ask the user.]`;
  if (quoted) return `${message}\n\n[这是管家按用户${used.briefRef ? `交办时说过的「${used.briefRef}」` : '定过的规矩'}代答的,不是用户现在说的。如果对不上,先停下来问用户。]`;
  return used && used.judgement ? `${message}\n\n[这是管家替用户拿的主意,用户没有亲口说过。理由:${used.judgement}。如果与委托相冲突,先停下来问用户。]` : message;
}

// ── 文字进线程,标记跟着进 ──
// 管家读过外部内容(网页、文件、交付)之后写给线程的话:目标会话落 stewardTaint(与 10 的粘性污染位同一格),代批闸据此把那条线程的
// 对外发送、推送远端交回给用户。活回合写登记表里那一份(引擎收尾时随它落盘),空闲的走会话的读改写。返回 false = 落不上,这句话不能自己递。
async function stewardTaintThread(sessionId, taint) {
  if (!taint) return true;
  const live = activeChildren.get(String(sessionId || ''));
  if (live) {
    if (!live.session || typeof live.session !== 'object') return false;
    live.session.stewardTaint = stewardTaintJoined(live.session.stewardTaint, taint);
    return true;
  }
  const written = await mutateSession(sessionId, fresh => { const mark = stewardTaintJoined(fresh.stewardTaint, taint); return mark === fresh.stewardTaint ? { abort: true } : void (fresh.stewardTaint = mark); }, { writer: 'steward_taint' }).catch(() => null);
  return Boolean(written && (written.ok || written.value === true));
}
function stewardTaintUndeliverable(ctx, sessionId) {
  return stewardFail('propose_required', `我这一回合读过外部内容(${stewardTurnTaintedBy(ctx).join('/')}),这条线程现在记不下「读过外部内容」的标记,这句话先交给用户`, { reason: 'steward_turn_tainted', selfTaintBy: stewardTurnTaintedBy(ctx), sessionId });
}

// ── 同一句话不递第二遍 ──
// 收件箱一来「做完了」,模型常把原来那句再递一次,线程就把同一题白答一遍。只比线程里最后一条用户消息(用户说的、管家递的都算),
// 忽略空白、句读和大小写(数字里的符号算数:15 与 1.5 不是一句)。用户开口的回合里照递,要不要再做一遍听用户的;
// 只拦模型在同一回合里递第二次。照递的还有:「继续」这类催办、上一回合没做完或失败。用户亲手打的话不经过这里(13br)。
const STEWARD_GO_ON_RE = /^(?:请|好的?|那|就|你)*(?:继续|接着|往下)|^(?:please)?(?:continue|goon|proceed|resume)/;
function stewardFoldMessage(value) {
  return String(value || '').split('<steward-brief')[0].normalize('NFKC').toLowerCase()
    .replace(/["'“”‘’「」『』()。!?;…、]+/g, '').replace(/[,.:](?![\p{L}\p{N}])|(?<!\d)[,:]/gu, '').replace(/\s+(?!\d)|(?<!\d)\s+/g, '');
}
async function stewardRepeatedMessage(sessionId, message, channel, ctx) {
  const text = stewardFoldMessage(message);
  if (ctx?.userPressed === true || ctx?.selfServe === true || !['turn', 'steer', 'queued'].includes(channel)
      || !text || text.length <= 24 && STEWARD_GO_ON_RE.test(text)) return null;
  const session = await loadSession(sessionId, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null);
  const messages = session?.messages || [];
  const at = messages.findLastIndex(m => m?.role === 'user');
  if (at < 0 || stewardFoldMessage(messages[at].content) !== text) return null;
  if (ctx?.trigger !== 'inbox') {
    const said = await stewardCurrentUserMessage(ctx);
    if (!said?.createdAt || String(messages[at].createdAt || '') < String(said.createdAt)) return null;
  }
  const title = stewardSanitizeText(sessionDisplayTitle(session), true);
  if (channel !== 'turn') return stewardFail('already_sent', `「${title}」正在处理这句话，没有再发一遍。告诉用户它还在做，不要重发`, { sessionId, state: 'running' });
  const last = session.stewardLastTurn;
  if (messages[at].unheard || detectDanglingTurn(session).dangling || last && Number(last.seq) >= Number(session.turnSeq) && last.ok === false) return null;
  const answer = messages.slice(at + 1).findLast(m => m?.role === 'assistant' && String(m.content || '').trim() && !m.exitCode);
  if (!answer) return null;
  return stewardFail('already_sent', `「${title}」已经收到并答完这句话，没有再发一遍。把它的回答告诉用户；要它做别的就把新的要求写清楚`,
    { sessionId, state: 'answered', lastAssistantText: stewardClipSay(redact(String(answer.content))) });
}

// 11) steward_thread_continue —— 原话直递。undoRef 锚在递话【前】的 turnSeq(rewindSession 的主键)。

// ── 给管家开的线程挑一个文件夹 ──────────────────────────────────────────────────────────────
// 把一个工作区路径字符串折成可逐字比较的规范形;非绝对路径一律折成 ''(相对路径会被 path.resolve
// 按【服务进程的 cwd】补全,那是一条无声的越权路,所以在这里就掐掉)。
function stewardCanonWorkspacePath(stewardWsPathRaw) {
  const cleaned = normalizeWorkspacePathString(stewardWsPathRaw);
  if (!cleaned || !path.isAbsolute(cleaned)) return '';
  return path.resolve(cleaned);
}

// win32 忽略大小写比较,其余平台逐字比较。理由两条:(1) NTFS/ReFS 默认不区分大小写,`C:\Work` 与
// `c:\work` 就是同一个目录,放行一个拒掉另一个是任意的;(2) 01-config 自己的 workspaces 去重键就是
// `p.toLowerCase()`,配置层已经把两种写法当成【同一行】—— 这里再做区分大小写就比表本身还严,会出现
// 「表里加不进第二份、传进来又被拒」的死角。非 win32 上文件系统真区分大小写,所以不折。
function stewardFoldWorkspacePath(stewardWsPathCanon) {
  return process.platform === 'win32' ? String(stewardWsPathCanon).toLowerCase() : String(stewardWsPathCanon);
}

const STEWARD_WORKSPACE_SLUG_MAX = 64;          // 目录名截到 64 字符(保留中文,只做文件系统安全处理)
const STEWARD_WORKSPACE_DERIVE_TRIES = 50;      // 撞名后缀上限:slug、slug-2 … slug-50

// 标题 → 目录名。非法字符表【复用 04 的 sanitizeFsSegmentName】(提交② 把 makeAttachmentRecord 里
// 那条内联正则抽成了函数),这里不另写第二份 —— 两处分叉的后果是「附件名安全、目录名不安全」。
function stewardWorkspaceSlug(stewardSlugTitle, stewardSlugSessionId) {
  const safe = sanitizeFsSegmentName(stewardSlugTitle)
    .replace(/\s+/g, ' ')                        // 制表/换行已被上面的控制字符档换成 '_',这里只并空格
    .replace(/_+/g, '_')                         // 连续替身并成一个:`<>:"` 不该变成四道下划线
    .slice(0, STEWARD_WORKSPACE_SLUG_MAX)
    // 首尾的替身/点/空格全剥掉。两个理由:Windows 目录名不许以点或空格【结尾】;而「"报告"」这种
    // 带引号的标题被替换后是 `_报告_`,首尾那两道下划线只是噪声。剥完为空 = 这条标题里没有任何
    // 可用作目录名的字符(整条都是非法字符),走下面的 id 回落。
    .replace(/^[_.\s]+/, '')
    .replace(/[_.\s]+$/, '');
  if (safe) return safe;
  // 标题为空,或整条被非法字符替换后只剩替身/点/空格 → 回落到线程 id。
  // 【与设计页的一处出入,如实记】§11.19.2 写「thread-<id 前 8 位>」,而 id 形如 sess_+16 位十六进制,
  // 直接切前 8 位得到的是 'sess_' + 3 位,几乎必然撞名;这里按【去掉 sess_ 前缀之后】的 8 位取。
  const short = String(stewardSlugSessionId || '').replace(/^sess_/, '').slice(0, 8);
  return 'thread-' + (short || 'unnamed');
}

// 这个文件夹归不归另一条线程。看两处:会话头上登记的 cwd(线程还在),和本进程刚分出去、还没落到会话头上的那几个
// (两条同名线程一前一后开,前一条的 cwd 要到它自己存盘那一刻才看得见)。线程删掉之后不再占着。
const stewardFolderClaims = new Map();   // 折叠后的路径 -> 分到它的线程 id
// 定时任务记着的文件夹也占着(13t taskWorkdirs):它的线程都删了,下一次触发还要回到那里。
async function stewardFolderTaken(dir, stewardOwnId, metas) {
  const key = stewardFoldWorkspacePath(stewardCanonWorkspacePath(dir));
  if (typeof SchedulerHooks.taskWorkdirs === 'function' && SchedulerHooks.taskWorkdirs().some(kept => stewardFoldWorkspacePath(stewardCanonWorkspacePath(kept)) === key)) return true;
  if (metas.some(meta => meta && meta.id !== stewardOwnId && !sessionMetaIsSteward(meta) && stewardFoldWorkspacePath(stewardCanonWorkspacePath(meta.cwd)) === key)) return true;
  const owner = stewardFolderClaims.get(key);
  return Boolean(owner && owner !== stewardOwnId && await stewardReadSessionHead(owner));
}
// 这个文件夹有没有 HyperLink 的账(作品、选用、还在做的)。账按文件夹的真实路径记在数据目录里(04jc project),组件的作品也不写进
// 工作文件夹,所以光看文件夹看不出来。只读,不替它建账本目录;文件夹没了按没有算,别的查不清按有算。
const hyperlinkRecordsIn = async dir => (await fsp.readdir(path.join(paths.data, 'hyperlink', HyperLinkReceipts.sha(await fsp.realpath(dir))))).length;
async function folderHasHyperLinkRecords(dir) {
  try { return await hyperlinkRecordsIn(dir) > 0; }
  catch (error) { return !(error && error.code === 'ENOENT'); }
}
// 线程从 from 换到 to:旧文件夹那本账里有东西就回旧文件夹,调用方(13d 改会话头、13k 管家改目录)据此说「旧文件夹里的作品留在那边」。
// 没有、查不清、或者查得太久(旧文件夹在断开的网络盘上)都回空串:不为一句提醒拖住换文件夹,也不说没把握的话。
async function hyperlinkWorksStayedIn(from, to) {
  if (!from || stewardSamePath(from, to)) return '';
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(() => resolve(0), 1500); });
  try { return await Promise.race([hyperlinkRecordsIn(from).catch(() => 0), late]) > 0 ? String(from) : ''; } finally { clearTimeout(timer); }
}
StewardHooks.worksStayedIn = hyperlinkWorksStayedIn;
// 撞名规则(§11.19.2):不存在 → 建它;已存在且【没人用过】(空的、没有别的线程登记、没有 HyperLink 的账)→ 直接复用
// (同一件事重开线程不该长出第二个空壳);否则试 -2、-3…。同名的是文件、或读不动 → 换下一个后缀(开线程不该因为
// 用户在 Ruyi 根下放了个同名文件就失败)。数字用完了用线程 id 兜底;还不行返回 dir:'' = 「没派生成」,调用方保持修前的回落链。
// 定时任务不走这里认回自己的文件夹:它记着 task.workdir(13t),每次触发都用同一个。
// 返回值带 created(117w-W1④ 小刀):建目录在 mutateConfig 的串行段里,失败回滚时只许删【本次新建】
// 的那个目录 —— 复用来的空目录可能是用户自己建的,删它就是删用户的东西。
// keptDir:调用方(定时任务)自己记着的那个文件夹。登记它的那一行没了、它又是空的,就还给它,不当成被别人占着。
async function stewardDeriveWorkspaceDir(stewardDeriveRoot, stewardDeriveSlug, stewardOwnId, metas, keptDir) {
  const names = Array.from({ length: STEWARD_WORKSPACE_DERIVE_TRIES }, (_, i) => i ? `${stewardDeriveSlug}-${i + 1}` : stewardDeriveSlug);
  names.push(stewardDeriveSlug + '-' + String(stewardOwnId || '').replace(/^sess_/, '').slice(0, 8));
  for (const name of names) {
    const dir = path.join(stewardDeriveRoot, name);
    const mine = stewardSamePath(dir, keptDir);
    if (!mine && await stewardFolderTaken(dir, stewardOwnId, metas)) continue;
    let entries = null;
    try {
      entries = await fsp.readdir(dir);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        try { await fsp.mkdir(dir, { recursive: true }); } catch { continue; }
        if (mine || !await folderHasHyperLinkRecords(dir)) return { dir, created: true };
        await stewardDiscardDerivedWorkspaceDir(dir);   // 文件夹被人删过,账还在
      }
      continue;
    }
    if (entries.length === 0 && (mine || !await folderHasHyperLinkRecords(dir))) return { dir, created: false };
  }
  return { dir: '', created: false };
}

// 回滚:只删【本次新建】的空目录(stewardDeriveWorkspaceDir 的 created 那一支)。非空就留着 ——
// 说明已经有别的东西写进去了,强删会毁用户数据。失败吞掉:回滚是尽力而为,它自己再抛出去会把
// 「派生没成」这件正事盖掉。
async function stewardDiscardDerivedWorkspaceDir(stewardDiscardDir) {
  if (!stewardDiscardDir) return;
  try { await fsp.rmdir(stewardDiscardDir); } catch { /* 非空,或已经被别人删了 */ }
}
