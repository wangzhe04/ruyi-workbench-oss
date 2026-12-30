// ============================================================================
// 第 123 波 M1 §3.1(37 号文;设计权威 29 号文 §3「数据模型」与 §4「调度器」):
// 定时任务的【纯函数】内核。
//
// 三条纪律(整份文件的存在理由):
//   ① **零 I/O、零全局可变状态、零时钟读取** —— 「现在几点」永远由调用方喂进来(nowMs/fromMs)。
//      假时钟 e2e(§3.4 的 WCW_SCHEDULER_CLOCK_FILE)与 unit/scheduler-core.test.js 都靠这一条:
//      只要时间是入参,月末/闰日/夏令时/错过时点就都能在毫秒级里穷举,不必真等到那一天。
//   ② **本地墙钟语义**(29 号文 §4「时区与夏令时」):at:'09:00' 表示【本地】9 点,不存 UTC 偏移;
//      每次触发之后重算下一次,不预先缓存多次 —— 跨 DST 边界由重算自然吸收。
//      具体后果:春季跳过的那一小时里的时点(America/New_York 3 月切换日的 02:30)由 JS 的 Date
//      归一到 03:30(那一天真的没有 02:30);秋季重复的那一小时只落在【第一次】上(下一次从次日零点
//      起算,不会把同一天的第二个 01:30 再触发一遍)。
//   ③ **只算,不判定副作用**。要不要真的补跑、要不要熔断、要不要出箱,全在 13s-scheduler.js;
//      这里只回答「下一个时点是几」「错过的那个时点在不在宽限内」「这条任务洗干净长什么样」。
//
// 落点(engine 层,manifest 中位于 06i-steward-core.js 之后、07-autonomy.js 之前;文件名按
// ENGINEERING-SPEC §1 的 ^0[56][a-z]?- 正则)。本文件【不引用任何模块符号】—— 连 PERMISSION_MODES
// 都不引:这里保留普通档及线程任务明确确认的全自动标记,真正的白名单和运行时上限留给 13s
// (它读得到 config,越界一律回落全局默认档)。这样本文件零入边零出边,不进任何环。
//
// 一条补丁纪律(32 号文 §4 纪律 11,本文件第一版真栽过):控制字符【不写转义字面量】。
// 第一版写了 /[<U+0000>-<U+001F>]/ 这种字符类,补丁传输层把 \uXXXX 当成转义解释,真往源码里写进了
// 裸 NUL 与 0x1F —— cat 出来一模一样,只有逐字节扫才看得见。改法见 schedulerStripControl:
// 按 charCodeAt 逐码位判,一个转义序列都不出现。
// ============================================================================

// 调度器的【延迟绑定命名空间】。先例逐字同款:06i 的 StewardHooks(「引擎侧纯函数与延迟绑定命名
// 空间,不实现,契约声明」)与 00-boot 的 EventStreamHooks。它住在这里而不是 13s,是因为填充方
// (13i 的 reminder 出箱写口,M2 §3.5)在 manifest 里排在 13s 【之前】—— 直接引用 13s 的函数名会是
// 一条新前向边;它只写 SchedulerHooks.onReminderDue,而 13i → 06j 是后向边。
// 契约(M1 只调用,不实现;M2 填充):
//   · onReminderDue(row)  —— reminder 载荷到点。row = { taskId, title, text, occurrenceKey, dueAt,
//                            firedAt, mode, sourceRef? }。写一行收件箱 reminder(「一句事实,不需要回答」)。
//   · onSchedulerNotice(row) —— 需要让用户知道、但不是 reminder 的三件事:
//                            row.kind ∈ 'skipped'(错过且不补) | 'tripped'(连败熔断) | 'needs_you'
//                            | 'unknown'(崩溃后结果未知) | 'day_full' / 'day_full_all'(今天跑满了,每天一条,带 limit) | 'asked'(用户让现在跑、管家先答了「已经开始」的那一次,带 outcome;13t 自己发);另带 taskId/title/occurrenceKey/mode/at。
//   · prepareThread(row)  —— 127 波 2-ter(45 号文 §2-quinquies):prompt 载荷【新开】线程时,13s 在
//                            createSession 之后、saveSession 之前调一次。row = { session, task, config }。
//                            填充方(13t)只改内存里的两份对象:① task.target.tier 非空 → 经管家那一条
//                            applyThreadTier 给 session 写 engineRoute(S-a,空就一个字都不碰);
//                            ② stewardEnabledV1 === true → session.cwd 换成这条任务自己固定的工作文件夹,
//                            首次派生时把路径记进服务端自有字段 task.workdir(S-b)。返回
//                            { tier, workdir:'reused'|'derived'|'fallback'|'', fallbackReason? },
//                            13s 据此决定要不要补写任务表、记一条回落日志。13s 直调 13k 会把 13k 拉进环,
//                            所以走这个口(13t → 13k/06i 都是既有的后向边)。
//   · chooseDispatch(row) —— 2026-12-22 用户拍板「定时任务改成先唤醒管家,由管家看任务和情况派发(已有线程/新开线程)」。会调模型的
//                            任务到点、没有指名线程时,13s 开线程之前问一次。row = { task, live, config, occurrenceKey }。填充方(13t)叫醒
//                            管家等它用 steward_schedule_run_now 定下来,返回 { sessionId?, note?, skills?, tier?, taintedBy? };
//                            管家关着、忙不过来、没答上来一律返回 null = 照原来的办法新开一条,绝不漏跑。登记、权限天花板、超时与记账不变。
//   · notRun(fromMs, toMs) —— 170-9:这段时间里哪几条任务没有照常跑、各几次,和一天之内还要触发几条(13h1 拼「你不在的时候」)。
//   · comesAgainSoon(taskId) —— 170-8:这条任务一小时之内还会再来吗。管家据此认「定时巡检」(13p stewardIsRound)。
//   · triesAgain(head)    —— 这条线程的上一回合是定时任务起的、没连上网,任务过几分钟自己会再来吗(13s 填充)。会:13i 先不报,13p 不替它发「继续」。
//   · stewardLook(row)    —— 170-10:target.steward 的任务到点,由管家自己看一眼,不开线程。row = { task, live, occurrenceKey, mode, starting, undone, wanted, onEvent };
//                            starting() 要在真正叫醒管家之前等它做完(13s 记 dispatched);那一次没成、又什么都没做,就等 undone()(13s 记回「还没开始」);等着的时候用户来要了,就等 wanted()(13s 记下有人在等,重启后接着看、看完答他)。填充方(13t)回 { outcome, error }。
//                            13s 直接调它,不经 schedulerNotify:抛出来的照任务出错记。
//   · threadHeld(row)     —— 170-6:任务要写进的那条线程,用户是不是说过先别动(13o1 填充)。row = { sessionId, task, occurrenceKey, mode },
//                            回 true = 这一次不跑。清单读不出来会抛,13s 直接调它、不经 schedulerNotify:那一次记失败,不当成「可以动」。
// 除后两条以外,口都是【旁路】:未填充时调用是无操作,填充方抛错也绝不反噬触发本身(13s 里整段 try 包住)——
// prepareThread 未填充 = 这一次既不套档位也不换文件夹,与修前逐字节同路;填充方把两件各自包住,
// 哪件出错哪件回落,不连累另一件。
const SchedulerHooks = {};

// ── 值域与上限(单一事实源;13s 与 API 都引用这里,不各写一份字面量)────────────────────────────
const SCHEDULER_SCHEDULE_KINDS = Object.freeze(['once', 'daily', 'weekly', 'monthly', 'cron']);
const SCHEDULER_PAYLOAD_KINDS = Object.freeze(['reminder', 'prompt', 'playbook']);
const SCHEDULER_TARGET_MODES = Object.freeze(['new-session', 'existing-session']);
const SCHEDULER_ON_MISSED = Object.freeze(['run-once-late', 'skip']);
// 失败后的处理:目前只有 'notify'(记账、计入连败、三次熔断)。29 号文设计过 'retry-once',但调度器从未实现它 ——
// 修前它被接受、落盘、回显,却没有任何代码读它,用户以为失败会自动重试。界面与管家工具也从没给过这个选项,
// 只有裸 HTTP body 能写进来。所以归一化时不再认它(回落 'notify',即它实际的行为);盘上已有的旧值装载时同样回落。
// 将来真要做重试,在这里加值的同时必须有 13s 的实现与 e2e,不要只加枚举。
const SCHEDULER_ON_FAILURE = Object.freeze(['notify']);
const SCHEDULER_FIRE_MODES = Object.freeze(['ontime', 'late', 'manual']);
const SCHEDULER_PHASES = Object.freeze(['registered', 'dispatched', 'running', 'reconciled']);
// 收尾行的两个原因码(outcome 都是 skipped):登记了没来得及开始、如意就关掉了;等管家选线程时用户把它撤了(暂停 / 删除 / 关掉调度器)。
const SCHEDULER_NOT_STARTED = 'not_started', SCHEDULER_WITHDRAWN = 'withdrawn';
// 第三个(也是 skipped):没跑成、过几分钟再来的那一次,再来时线程里已经有人接着做了(管家、用户自己)。不跑第二遍,也不算没跑。
const SCHEDULER_CARRIED_ON = 'carried_on';
const SCHEDULER_OUTCOMES = Object.freeze(['succeeded', 'failed', 'needs_you', 'skipped', 'unknown']);
// needs_you 的第二种原因(第一种是等你批准 permission_denied):回合没有正常收尾(09 result.incompleteReason),
// 但此前已经成功执行过有副作用的操作(09 result.effectsApplied)。错误码 = 本前缀 + 原因,例如 may_have_executed:empty_reply;
// fires 行的 error、会话头 stewardLastTurn.errorClass、needs_you 通知的 reason 共用。读它的有 13s(记账)、13t(通知措辞)、
// 13p(管家不自动重试)与界面 steward-settings scheduleRecoveryKey(前端抄同一字面量)。住在这里而不是 13s:13p 排在 13s 之前,
// 直接引用 13s 会是一条新前向边。
const SCHEDULER_MAY_HAVE_EXECUTED = 'may_have_executed:';
function schedulerMayHaveExecuted(error) {
  return typeof error === 'string' && error.startsWith(SCHEDULER_MAY_HAVE_EXECUTED);
}
const SCHEDULER_CREATORS = Object.freeze(['user', 'steward']);
// 127 波 2-ter S-a:定时任务开的线程用哪一档模型。**与 13f steward_thread_new 的 tier 枚举是同一份值域**,
// 这里抄字面量而不引用 —— 本文件零引用(见文件头),而 13f 在 manifest 里排在后面。两处相等由
// unit/scheduler-core.test.js 的 ⑧ 段对真产物逐项钉住(13f 那一份从 buildOpenAiTools 的管家工具表里取)。
const SCHEDULER_THREAD_TIERS = Object.freeze(['strong', 'fast']);
// 127 波 2-ter S-b:task.workdir(服务端自有,见 normalizeSchedulerTask 的 ⑦ 段)的长度上限,
// 与 01-config normalizeWorkspacePathString 截断工作区路径的 1000 同一个数。
const SCHEDULER_WORKDIR_CHARS = 1000;

// 29 号文 §10 红线第三条:任务载荷里不得出现本地命令、密钥、环境变量与数据目录。
// 判据是【键名】而不是值:载荷是模型能写的地方,「值看起来没问题」不是安全边界。深扫整棵载荷树,
// 命中一个就整条拒(不静默删键 —— 静默删会让下单方以为自己那条约定生效了)。
// cwd 也在表里:本刀的 target 不接受 cwd(见 normalizeSchedulerTask 的 target 段),载荷里出现它
// 只可能是想绕过工作区表。
const SCHEDULER_FORBIDDEN_PAYLOAD_KEYS = Object.freeze(['localCommand', 'env', 'apiKey', 'dataRoot', 'cwd']);

const SCHEDULER_LIMITS = Object.freeze({
  maxTasks: 200,                 // 29 号文 §3:任务定义上限
  titleChars: 120,
  textChars: 4000,
  graceMinutesMin: 0,
  graceMinutesMax: 10080,        // 7 天
  graceMinutesDefault: 720,      // 29 号文 §3 的缺省
  maxRunsPerDayMin: 1,
  maxRunsPerDayMax: 200,
  // 170-2:24 = 「没有写」。3.3 及以前每条任务都被替写了 24,半小时一次的巡检从零点数到中午就停了。现在读到 24 就按时间表走
  // (13s schedulerDayFull);盘上仍写 24,退回 3.3 时它照自己的规矩。写成别的数(只有接口能写)照那个数。
  maxRunsPerDayDefault: 24,
  timeoutMinutesMin: 1,
  timeoutMinutesMax: 720,
  timeoutMinutesDefault: 30,
  globalRunsPerDay: 200,         // 29 号文 §4「上限」:全局每日触发上限
  consecutiveFailuresTrip: 3,    // 连败 3 次熔断
  askWaitMinutesMin: 1,          // §3.3 无人值守 ask 的等待窗口(config.schedulerAskWaitMinutes 的钳区间)
  askWaitMinutesMax: 240,
  askWaitMinutesDefault: 30,
});

// 缺省 policy(37 号文 §3.1 逐字)。数值全部取自 SCHEDULER_LIMITS,不在这里重写字面量。
const SCHEDULER_DEFAULT_POLICY = Object.freeze({
  onMissed: 'run-once-late',
  graceMinutes: SCHEDULER_LIMITS.graceMinutesDefault,
  maxRunsPerDay: SCHEDULER_LIMITS.maxRunsPerDayDefault,
  timeoutMinutes: SCHEDULER_LIMITS.timeoutMinutesDefault,
  onFailure: 'notify',
});

// ── 控制字符清洗(零转义字面量;见文件头「一条补丁纪律」)──────────────────────────────────────
const SCHEDULER_CODE_TAB = 9;
const SCHEDULER_CODE_LF = 10;
const SCHEDULER_CODE_CR = 13;
const SCHEDULER_CODE_SPACE = 32;
const SCHEDULER_CODE_DEL = 127;
const SCHEDULER_TEXT_SPACE = String.fromCharCode(SCHEDULER_CODE_SPACE);
const SCHEDULER_TEXT_LF = String.fromCharCode(SCHEDULER_CODE_LF);
// keepLines=false:整段折成单行(标题、id 这类);keepLines=true:保留换行(载荷正文)。
// CRLF 与裸 CR 一律折成一个换行,制表折成空格,其余 C0 控制字符与 DEL 直接丢。
function schedulerStripControl(schedTextRaw, schedKeepLines) {
  const source = String(schedTextRaw == null ? '' : schedTextRaw);
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (code === SCHEDULER_CODE_CR) {
      if (source.charCodeAt(i + 1) === SCHEDULER_CODE_LF) i++;
      out += schedKeepLines ? SCHEDULER_TEXT_LF : SCHEDULER_TEXT_SPACE;
      continue;
    }
    if (code === SCHEDULER_CODE_LF) { out += schedKeepLines ? SCHEDULER_TEXT_LF : SCHEDULER_TEXT_SPACE; continue; }
    if (code === SCHEDULER_CODE_TAB) { out += SCHEDULER_TEXT_SPACE; continue; }
    if (code < SCHEDULER_CODE_SPACE || code === SCHEDULER_CODE_DEL) continue;
    out += source[i];
  }
  return out;
}
function schedulerCleanLine(schedTextRaw, schedMaxChars) {
  return schedulerStripControl(schedTextRaw, false).trim().slice(0, schedMaxChars);
}
function schedulerCleanBlock(schedTextRaw, schedMaxChars) {
  return schedulerStripControl(schedTextRaw, true).trim().slice(0, schedMaxChars);
}

// ── 时间小工具(全部走本地时区的 Date 构造;不做任何 UTC 偏移运算)──────────────────────────────
// new Date(y, m + 1, 0) = 下个月的第 0 天 = 本月最后一天。闰年 2 月自动 29。
function schedulerDaysInMonth(schedYear, schedMonth) {
  return new Date(schedYear, schedMonth + 1, 0).getDate();
}
// 本地墙钟 → epoch ms。**故意不校验「这个本地时刻是否存在」**:春季跳过的那一小时里的时刻由 JS
// 归一到跳过之后(02:30 → 03:30),这正是纪律②要的「由重算吸收」。
function schedulerLocalMs(schedYear, schedMonth, schedDay, schedHour, schedMinute) {
  return new Date(schedYear, schedMonth, schedDay, schedHour, schedMinute, 0, 0).getTime();
}
function schedulerParseHhMm(schedAtRaw) {
  const matched = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(schedulerCleanLine(schedAtRaw, 8));
  return matched ? { hour: Number(matched[1]), minute: Number(matched[2]) } : null;
}
// 'YYYY-MM-DD' → {year, month(0基), day};**真实性校验**:2027-02-29 不存在 → null(闰日只在闰年过得去)。
function schedulerParseYmd(schedDateRaw) {
  const matched = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(schedulerCleanLine(schedDateRaw, 12));
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > schedulerDaysInMonth(year, month - 1)) return null;
  return { year, month: month - 1, day };
}

// ── cron(自写最小 5 字段解析,零依赖;29 号文 §3「parseCronExpr」)──────────────────────────────
// 支持 *、a、a-b、a,b、*/n、a-b/n、a/n(a 到上界步进 n);不支持名字(JAN/MON)与 @reserved 别名。
// 越界/写法不认识一律 null,由 parseCronExpr 翻成稳定的 {ok:false}。
function schedulerCronField(schedFieldRaw, schedLo, schedHi) {
  // 局部名【不能】叫 text:32 号文 §4 纪律 12 —— 依赖图把裸标识符当跨模块符号,
  // `text` 命中 00-boot 的顶层 text(),会凭空生成一条 06j → 00-boot 的边(本文件第一版实测红过)。
  const fieldText = schedulerCleanLine(schedFieldRaw, 200);
  if (!fieldText) return null;
  const values = new Set();
  for (const chunk of fieldText.split(',')) {
    const piece = chunk.trim();
    if (!piece) return null;
    let rangeText = piece;
    let step = 1;
    const slash = piece.indexOf('/');
    if (slash >= 0) {
      rangeText = piece.slice(0, slash);
      const stepText = piece.slice(slash + 1);
      if (!/^[0-9]{1,4}$/.test(stepText)) return null;
      step = Number(stepText);
      if (step < 1) return null;
    }
    let start;
    let end;
    if (rangeText === '*') { start = schedLo; end = schedHi; }
    else {
      const dash = rangeText.indexOf('-');
      if (dash > 0) {
        const lowText = rangeText.slice(0, dash);
        const highText = rangeText.slice(dash + 1);
        if (!/^[0-9]{1,4}$/.test(lowText) || !/^[0-9]{1,4}$/.test(highText)) return null;
        start = Number(lowText); end = Number(highText);
      } else {
        if (!/^[0-9]{1,4}$/.test(rangeText)) return null;
        start = Number(rangeText);
        // 5/15 = 从 5 起按 15 步进到上界(POSIX cron 的既有语义);裸 5 就是单值。
        end = slash >= 0 ? schedHi : start;
      }
    }
    if (start < schedLo || end > schedHi || start > end) return null;
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return values.size ? values : null;
}

// 返回 { ok:true, expr, minute[], hour[], dom[], month[], dow[], domRestricted, dowRestricted }
// 或 { ok:false, error }。domRestricted/dowRestricted 记录「这一列写的是不是 *」—— POSIX 的并集规则
// (日与周同时限定时取【或】)只有靠这两个旗才判得出来。
function parseCronExpr(schedExprRaw) {
  const parts = schedulerCleanLine(schedExprRaw, 240).split(/\s+/).filter(Boolean);
  if (parts.length !== 5) return { ok: false, error: 'cron 表达式必须是 5 个字段(分 时 日 月 周)' };
  const minute = schedulerCronField(parts[0], 0, 59);
  const hour = schedulerCronField(parts[1], 0, 23);
  const dom = schedulerCronField(parts[2], 1, 31);
  const month = schedulerCronField(parts[3], 1, 12);
  const dowRaw = schedulerCronField(parts[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dowRaw) {
    return { ok: false, error: 'cron 字段值越界或写法不认识(只支持 * , - / 与数字)' };
  }
  const sorted = source => [...source].sort((a, b) => a - b);
  // 周日两种写法(0 与 7)折成同一个值,否则 0-7 会被当成 8 个不同的星期。
  const dow = new Set(sorted(dowRaw).map(value => (value === 7 ? 0 : value)));
  return {
    ok: true,
    expr: parts.join(' '),
    minute: sorted(minute),
    hour: sorted(hour),
    dom: sorted(dom),
    month: sorted(month),
    dow: sorted(dow),
    domRestricted: parts[2] !== '*',
    dowRestricted: parts[4] !== '*',
  };
}

// 某一天(本地)是否命中 cron 的日期部分。29 号文 §3:日与周同时给时按 POSIX 取【并集】。
function schedulerCronDayMatches(schedParsed, schedYear, schedMonth, schedDay) {
  if (!schedParsed.month.includes(schedMonth + 1)) return false;
  const weekday = new Date(schedYear, schedMonth, schedDay).getDay();
  const domHit = schedParsed.dom.includes(schedDay);
  const dowHit = schedParsed.dow.includes(weekday);
  if (schedParsed.domRestricted && schedParsed.dowRestricted) return domHit || dowHit;
  if (schedParsed.domRestricted) return domHit;
  if (schedParsed.dowRestricted) return dowHit;
  return true;
}

// cron 的下一个时点。按【天】外循环、命中的那天再走 hour × minute —— 纯分钟外循环在
// `0 0 29 2 *`(只在闰年)这种表达式上要走两百多万次,按天走最多 366×5 次。
const SCHEDULER_CRON_DAY_SCAN = 366 * 5;   // 五年扫不到 = 这条 cron 永远不会再触发(如 0 0 30 2 *)
function schedulerCronNextFireAt(schedParsed, schedFromMs) {
  const cursor = new Date(schedFromMs);
  // 前一天的 23:59 可能被顺延到今天，仍按原日期匹配星期和日号。
  if (schedulerLocalMs(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1, 23, 59) > schedFromMs) cursor.setDate(cursor.getDate() - 1);
  let year = cursor.getFullYear(), month = cursor.getMonth(), day = cursor.getDate(), earliest = Infinity;
  for (let scanned = 0; scanned < SCHEDULER_CRON_DAY_SCAN; scanned++) {
    if (schedulerCronDayMatches(schedParsed, year, month, day)) {
      // 拨快时跳过的时刻会顺延，钟面顺序可能颠倒。只在这天比较全天候选的实际时间。
      const gap = new Date(year, month, day, 0, 0, -1).getTimezoneOffset() > new Date(year, month, day + 1, 0, 0, -1).getTimezoneOffset();
      const floorHour = gap || scanned ? 0 : cursor.getHours(), floorMinute = gap || scanned ? 0 : cursor.getMinutes();
      for (const hour of schedParsed.hour) {
        if (hour < floorHour) continue;
        for (const minute of schedParsed.minute) {
          if (hour === floorHour && minute < floorMinute) continue;
          const candidate = schedulerLocalMs(year, month, day, hour, minute);
          if (candidate <= schedFromMs) continue;
          earliest = Math.min(earliest, candidate);
          if (!gap) return earliest;
        }
      }
    }
    const nextDay = new Date(year, month, day + 1, 0, 0, 0, 0);
    if (earliest <= nextDay.getTime()) return earliest;
    year = nextDay.getFullYear(); month = nextDay.getMonth(); day = nextDay.getDate();
  }
  return null;
}

// ── nextFireAt:下一个【严格晚于 fromMs】的触发时刻(epoch ms);永不再触发时返回 null ──────────
// 五种计划共用一个出口。非法计划(时间格式坏、once 的日期不存在、weekly 没给 days …)一律 null ——
// 归一化已经把这些挡在建任务那一步,这里的 null 是第二道网,不是给用户看的错误。
function nextFireAt(schedPlanRaw, schedFromMs) {
  const plan = (schedPlanRaw && typeof schedPlanRaw === 'object' && !Array.isArray(schedPlanRaw)) ? schedPlanRaw : null;
  const from = Number(schedFromMs);
  if (!plan || !Number.isFinite(from)) return null;
  if (plan.tz && plan.tz !== 'local') return schedulerZonedNextFireAt(plan, from);
  const kind = String(plan.kind || '');
  if (kind === 'cron') {
    const parsed = parseCronExpr(plan.expr);
    return parsed.ok ? schedulerCronNextFireAt(parsed, from) : null;
  }
  const time = schedulerParseHhMm(plan.at);
  if (!time) return null;
  const base = new Date(from);
  if (kind === 'once') {
    const date = schedulerParseYmd(plan.date);
    if (!date) return null;
    const ms = schedulerLocalMs(date.year, date.month, date.day, time.hour, time.minute);
    return ms > from ? ms : null;      // 过期的 once 不再触发(37 号文 §3.1)
  }
  if (kind === 'daily' || kind === 'weekly') {
    const weekly = kind === 'weekly', days = weekly && Array.isArray(plan.days) ? plan.days.map(Number) : [];
    // 昨天的最后一小时可能顺延到今天，周计划也按顺延前的星期匹配。
    for (let offset = -1; offset <= (weekly ? 8 : 2); offset++) {
      if (weekly && !days.includes((base.getDay() + offset + 7) % 7)) continue;
      const ms = schedulerLocalMs(base.getFullYear(), base.getMonth(), base.getDate() + offset, time.hour, time.minute);
      if (ms > from) return ms;
    }
    return null;
  }
  if (kind === 'monthly') {
    const wanted = Number(plan.dayOfMonth);
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > 31) return null;
    let year = base.getFullYear();
    let month = base.getMonth();
    for (let offset = 0; offset <= 24; offset++) {
      // **月末钳位**(37 号文 §3.1):31 号在 2 月是 28/29、在 4 月是 30。钳位不是回退到上个月,
      // 也不是溢出到下个月 1 号 —— new Date(y, 1, 31) 会悄悄变成 3 月 3 日,那正是要避开的坑。
      const day = Math.min(wanted, schedulerDaysInMonth(year, month));
      const ms = schedulerLocalMs(year, month, day, time.hour, time.minute);
      if (ms > from) return ms;
      month += 1;
      if (month > 11) { month = 0; year += 1; }
    }
    return null;
  }
  return null;
}

// Keep the same wall-clock calendar and DST contract for an explicitly selected
// IANA zone. Intl is built into Node; no global TZ mutation or external service.
function schedulerZoneParts(schedMs, schedZone, schedFormatter = null) {
  const fields = (schedFormatter || new Intl.DateTimeFormat('en-US', { timeZone: schedZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })).formatToParts(schedMs);
  return Object.fromEntries(fields.filter(item => item.type !== 'literal').map(item => [item.type, Number(item.value)]));
}
// How far the clock of a zone is from UTC at this whole minute. Asking Intl is slow, and around a change of the clock a task for every minute
// asks for thousands of minutes: a quarter of an hour that begins and ends with the same answer is remembered, one that does not is asked by the minute.
const schedulerZoneQuarters = new Map();
function schedulerZoneOffset(schedMs, schedZone, schedFormatter) {
  const ask = at => { const parts = schedulerZoneParts(at, schedZone, schedFormatter); return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - at; };
  const start = Math.floor(schedMs / 900000) * 900000, key = schedZone + '|' + start;
  if (!schedulerZoneQuarters.has(key)) {
    if (schedulerZoneQuarters.size >= 4000) schedulerZoneQuarters.clear();
    const first = ask(start);
    schedulerZoneQuarters.set(key, first === ask(start + 14 * 60000) ? first : null);
  }
  return schedulerZoneQuarters.get(key) ?? ask(schedMs);
}
function schedulerZoneWallMs(schedDate, schedHour, schedMinute, schedZone, schedFormatter, schedOffsets) {
  const wall = Date.UTC(schedDate.getUTCFullYear(), schedDate.getUTCMonth(), schedDate.getUTCDate(), schedHour, schedMinute);
  if (schedOffsets.size === 1) return wall - [...schedOffsets][0];   // no change of the clock around this day: nothing to look up, for a task every minute 1440 times
  const candidates = [...schedOffsets].map(offset => {
    const ms = wall - offset;
    return { ms, shift: schedulerZoneOffset(ms, schedZone, schedFormatter) - offset };
  });
  const exact = candidates.filter(row => row.shift === 0).sort((a, b) => a.ms - b.ms);
  if (exact.length) return exact[0].ms; // fold: first occurrence only
  const forward = candidates.filter(row => row.shift > 0).sort((a, b) => a.shift - b.shift);
  return forward.length ? forward[0].ms : null; // gap: advance by its size
}
function schedulerZonedNextFireAt(schedPlan, schedFrom) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', { timeZone: schedPlan.tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    const parts = schedulerZoneParts(schedFrom, schedPlan.tz, formatter);
    const parsed = schedPlan.kind === 'cron' ? parseCronExpr(schedPlan.expr) : null;
    const clock = parsed ? null : schedulerParseHhMm(schedPlan.at);
    if (parsed ? !parsed.ok : !clock) return null;
    const once = schedPlan.kind === 'once' ? schedulerParseYmd(schedPlan.date) : null;
    if (schedPlan.kind === 'once' && !once) return null;
    // A gap can shift yesterday's last hour past midnight. Compare it with today's first runs.
    let nextCandidate = null;
    for (let index = once ? 0 : -1; index < (once ? 1 : SCHEDULER_CRON_DAY_SCAN); index++) {
      const date = once ? new Date(Date.UTC(once.year, once.month, once.day)) : new Date(Date.UTC(parts.year, parts.month - 1, parts.day + index));
      const year = date.getUTCFullYear(), month = date.getUTCMonth(), day = date.getUTCDate();
      const kind = schedPlan.kind;
      if (kind === 'once' && schedPlan.date !== date.toISOString().slice(0, 10)) continue;
      if (kind === 'weekly' && !(schedPlan.days || []).includes(date.getUTCDay())) continue;
      if (kind === 'monthly' && day !== Math.min(schedPlan.dayOfMonth, schedulerDaysInMonth(year, month))) continue;
      if (parsed && !schedulerCronDayMatches(parsed, year, month, day)) continue;
      if (!['once', 'daily', 'weekly', 'monthly', 'cron'].includes(kind)) return null;
      const offsets = new Set(), nextMidnight = date.getTime() + 86400000;
      for (const delta of [-36, -12, 0, 12, 36]) offsets.add(schedulerZoneOffset(date.getTime() + delta * 3600000, schedPlan.tz, formatter));
      if (nextMidnight - Math.min(...offsets) <= schedFrom) continue;
      for (const hour of (parsed ? parsed.hour : [clock.hour])) for (const minute of (parsed ? parsed.minute : [clock.minute])) {
        const candidate = schedulerZoneWallMs(date, hour, minute, schedPlan.tz, formatter, offsets);
        // Gap-forward conversion can reorder wall candidates (including a
        // non-hour gap). Select by epoch after converting the whole bounded day.
        if (candidate != null && candidate > schedFrom && (nextCandidate == null || candidate < nextCandidate)) nextCandidate = candidate;
      }
      if (nextCandidate != null && nextCandidate <= nextMidnight - Math.max(...offsets)) return nextCandidate;
    }
    return nextCandidate;
  } catch { /* invalid zone or calendar */ }
  return null;
}

// ── occurrenceKey / missedOccurrence ─────────────────────────────────────────────────────────
// 一次「应该发生的触发」的稳定身份(37 号文 §3.1):taskId@dueIso。
// 重试引用同一 occurrence(executionGeneration 递增),「再跑一次」是新 occurrence(manual)。
function occurrenceKey(schedTaskId, schedDueMs) {
  const ms = Number(schedDueMs);
  const iso = Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  return String(schedTaskId == null ? '' : schedTaskId) + '@' + iso;
}

// 启动恢复用:这条任务有没有一个「本该触发但没跑成」的时点,以及它在不在宽限里。
// 事实源是任务自己的 state.nextFireAt —— 它在每次触发收尾时被重算,所以「它 <= 现在」就等价于
// 「那一刻没人来触发」。回 null = 没错过。
//   · withinGrace —— 距今是否 <= policy.graceMinutes;
//   · runLate     —— withinGrace 且 onMissed === 'run-once-late'(= 该补跑一次,只补一次)。
function missedOccurrence(schedTaskRaw, schedNowMs) {
  const task = (schedTaskRaw && typeof schedTaskRaw === 'object' && !Array.isArray(schedTaskRaw)) ? schedTaskRaw : null;
  const now = Number(schedNowMs);
  if (!task || !Number.isFinite(now)) return null;
  const state = (task.state && typeof task.state === 'object') ? task.state : {};
  const dueMs = Date.parse(String(state.nextFireAt || ''));
  if (!Number.isFinite(dueMs) || dueMs > now) return null;
  const policy = (task.policy && typeof task.policy === 'object') ? task.policy : SCHEDULER_DEFAULT_POLICY;
  const graceRaw = Number(policy.graceMinutes);
  const graceMinutes = Number.isFinite(graceRaw) ? graceRaw : SCHEDULER_DEFAULT_POLICY.graceMinutes;
  const original = state.again?.at === state.nextFireAt ? state.again.dueMs : dueMs;
  const withinGrace = now - original <= graceMinutes * 60000;
  return {
    dueMs,
    occurrenceKey: occurrenceKey(task.id, dueMs),
    lateByMs: now - dueMs,
    graceMinutes,
    withinGrace,
    runLate: withinGrace && String(policy.onMissed || '') === 'run-once-late',
    mode: 'late',
  };
}

// 170-2:这份计划在 nowMs 那一天(本地)一共到点几次,数到 schedMost 为止。**要用时现算,不写进任务**:半小时一次是 48。
function schedulerRunsOfDay(schedPlan, schedNowMs, schedMost = SCHEDULER_LIMITS.maxRunsPerDayMax) {
  const base = new Date(schedNowMs), year = base.getFullYear(), month = base.getMonth(), day = base.getDate();
  const dayEnds = new Date(year, month, day + 1).getTime();
  let runs = 0;
  for (let due = nextFireAt(schedPlan, new Date(year, month, day).getTime() - 1); due != null && due < dayEnds && runs < schedMost; due = nextFireAt(schedPlan, due)) runs += 1;
  return runs;
}

// ── describeSchedule:结构化计划 → 【i18n 键 + 参数】(29 号文 §3;UI 与管家回读确认共用)──────
// 纯函数【只】返回键与参数,文案住 locale 文件(M2 §3.6 补四份)。locale 入参只是回显 ——
// 键不随语言变,把它带在返回值里是为了让调用方一眼看出「这份描述是给谁看的」。
const SCHEDULER_DOW_KEYS = Object.freeze([
  'scheduler.dow.0', 'scheduler.dow.1', 'scheduler.dow.2', 'scheduler.dow.3',
  'scheduler.dow.4', 'scheduler.dow.5', 'scheduler.dow.6',
]);
function describeSchedule(schedPlanRaw, schedLocaleRaw) {
  const locale = String(schedLocaleRaw || '') === 'en' ? 'en' : 'zh';
  const plan = (schedPlanRaw && typeof schedPlanRaw === 'object' && !Array.isArray(schedPlanRaw)) ? schedPlanRaw : null;
  const invalid = { key: 'scheduler.describe.invalid', params: {}, locale };
  if (!plan) return invalid;
  const kind = String(plan.kind || '');
  if (kind === 'cron') {
    const parsed = parseCronExpr(plan.expr);
    return parsed.ok ? { key: 'scheduler.describe.cron', params: { expr: parsed.expr }, locale } : invalid;
  }
  const time = schedulerParseHhMm(plan.at);
  if (!time) return invalid;
  const at = schedulerCleanLine(plan.at, 8);
  if (kind === 'once') {
    const date = schedulerParseYmd(plan.date);
    if (!date) return invalid;
    return {
      key: 'scheduler.describe.once',
      params: { year: date.year, month: date.month + 1, day: date.day, time: at },
      locale,
    };
  }
  if (kind === 'daily') return { key: 'scheduler.describe.daily', params: { time: at }, locale };
  if (kind === 'weekly') {
    const days = Array.isArray(plan.days)
      ? [...new Set(plan.days.map(Number).filter(value => Number.isInteger(value) && value >= 0 && value <= 6))].sort((a, b) => a - b)
      : [];
    if (!days.length) return invalid;
    const asText = days.join(',');
    if (asText === '1,2,3,4,5') return { key: 'scheduler.describe.weekly.weekdays', params: { time: at }, locale };
    if (asText === '0,6') return { key: 'scheduler.describe.weekly.weekend', params: { time: at }, locale };
    return {
      key: 'scheduler.describe.weekly',
      params: { days, dayKeys: days.map(value => SCHEDULER_DOW_KEYS[value]), time: at },
      locale,
    };
  }
  if (kind === 'monthly') {
    const wanted = Number(plan.dayOfMonth);
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > 31) return invalid;
    // 31 号 = 「每月最后一天」:钳位语义下它在 2 月就是 28/29、4 月就是 30,回读时必须说人话,
    // 不能印一句「每月 31 日」然后在 2 月 28 日触发(那是回读与行为不一致)。
    if (wanted === 31) return { key: 'scheduler.describe.monthly.lastDay', params: { time: at }, locale };
    return { key: 'scheduler.describe.monthly', params: { day: wanted, time: at }, locale };
  }
  return invalid;
}

// ── normalizeSchedulerTask:把外面递进来的一坨洗成 29 号文 §3 的形状 ──────────────────────────
// 失败一律返回 { ok:false, code, message }(稳定信封,API 直接透出);成功返回 { ok:true, task }。
// 深扫禁止键。数组也要进(载荷里塞一个 [{env:{}}] 一样是绕过)。深度上限 8 防自引用/畸形深树。
function schedulerFindForbiddenKey(schedValue, schedDepth) {
  const depth = Number(schedDepth) || 0;
  if (depth > 8 || !schedValue || typeof schedValue !== 'object') return '';
  if (Array.isArray(schedValue)) {
    for (const item of schedValue) {
      const hit = schedulerFindForbiddenKey(item, depth + 1);
      if (hit) return hit;
    }
    return '';
  }
  for (const key of Object.keys(schedValue)) {
    if (SCHEDULER_FORBIDDEN_PAYLOAD_KEYS.includes(key)) return key;
    const hit = schedulerFindForbiddenKey(schedValue[key], depth + 1);
    if (hit) return hit;
  }
  return '';
}
function schedulerClampInt(schedValueRaw, schedLo, schedHi, schedFallback) {
  const value = Number(schedValueRaw);
  return Number.isFinite(value) ? Math.min(schedHi, Math.max(schedLo, Math.round(value))) : schedFallback;
}
// schedAbout:表单里人自己填错的两处(cron 写法、时间已过)另给一个名字,界面按它说话(13s 的 HTTP 面);工具面仍是同一个 code。
function schedulerFail(schedCode, schedMessage, schedAbout = '') {
  return { ok: false, code: String(schedCode), message: String(schedMessage), ...(schedAbout ? { about: schedAbout } : {}) };
}

function normalizeSchedulerTask(schedRawTask, schedNowMs) {
  const raw = (schedRawTask && typeof schedRawTask === 'object' && !Array.isArray(schedRawTask)) ? schedRawTask : null;
  if (!raw) return schedulerFail('invalid_request', 'task must be an object');
  const now = Number.isFinite(Number(schedNowMs)) ? Number(schedNowMs) : 0;
  const nowIsoText = new Date(now).toISOString();

  const title = schedulerCleanLine(raw.title, SCHEDULER_LIMITS.titleChars);
  if (!title) return schedulerFail('invalid_request', 'title is required');

  // ① 计划
  const rawSchedule = (raw.schedule && typeof raw.schedule === 'object' && !Array.isArray(raw.schedule)) ? raw.schedule : null;
  if (!rawSchedule) return schedulerFail('invalid_request', 'schedule is required');
  const kind = String(rawSchedule.kind || '');
  if (!SCHEDULER_SCHEDULE_KINDS.includes(kind)) {
    return schedulerFail('invalid_request', 'schedule.kind must be one of ' + SCHEDULER_SCHEDULE_KINDS.join('/'));
  }
  const schedule = { kind };
  if (kind === 'cron') {
    const parsed = parseCronExpr(rawSchedule.expr);
    if (!parsed.ok) return schedulerFail('invalid_request', parsed.error, 'invalid_cron');
    schedule.expr = parsed.expr;
  } else {
    const time = schedulerParseHhMm(rawSchedule.at);
    if (!time) return schedulerFail('invalid_request', 'schedule.at must be HH:MM (24h, local wall clock)');
    schedule.at = schedulerCleanLine(rawSchedule.at, 8);
    if (kind === 'once') {
      const date = schedulerParseYmd(rawSchedule.date);
      if (!date) return schedulerFail('invalid_request', 'schedule.date must be an existing calendar day YYYY-MM-DD');
      schedule.date = schedulerCleanLine(rawSchedule.date, 12);
    }
    if (kind === 'weekly') {
      const days = Array.isArray(rawSchedule.days)
        ? [...new Set(rawSchedule.days.map(Number).filter(value => Number.isInteger(value) && value >= 0 && value <= 6))].sort((a, b) => a - b)
        : [];
      if (!days.length) return schedulerFail('invalid_request', 'schedule.days must hold at least one weekday (0=Sunday..6=Saturday)');
      schedule.days = days;
    }
    if (kind === 'monthly') {
      const wanted = Number(rawSchedule.dayOfMonth);
      if (!Number.isInteger(wanted) || wanted < 1 || wanted > 31) {
        return schedulerFail('invalid_request', 'schedule.dayOfMonth must be an integer in [1,31] (31 = last day of every month)');
      }
      schedule.dayOfMonth = wanted;
    }
  }
  // 时区字段只记「系统本地」这一个事实(29 号文 §3 的 tz 列);不接受用户指定别的时区(非目标)。
  schedule.tz = schedulerCleanLine(rawSchedule.tz || 'local', 100);
  if (schedule.tz !== 'local') {
    try { schedule.tz = new Intl.DateTimeFormat('en', { timeZone: schedule.tz }).resolvedOptions().timeZone; }
    catch { return schedulerFail('invalid_timezone', 'choose a valid time zone'); }
  }

  // ② 载荷
  const rawPayload = (raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)) ? raw.payload : null;
  if (!rawPayload) return schedulerFail('invalid_request', 'payload is required');
  const payloadKind = String(rawPayload.kind || '');
  if (!SCHEDULER_PAYLOAD_KINDS.includes(payloadKind)) {
    return schedulerFail('invalid_request', 'payload.kind must be one of ' + SCHEDULER_PAYLOAD_KINDS.join('/') + ' (other payload kinds are not supported yet)');
  }
  const forbidden = schedulerFindForbiddenKey(rawPayload, 0);
  if (forbidden) {
    return schedulerFail('payload_forbidden_key',
      'payload must not carry ' + forbidden + ' (local commands, secrets, environment variables and the data directory must never go into a task payload)');
  }
  // 同上:局部名不能叫 text(纪律 12)。
  const payloadText = schedulerCleanBlock(rawPayload.text, SCHEDULER_LIMITS.textChars);
  if (payloadKind !== 'playbook' && !payloadText) return schedulerFail('invalid_request', 'payload.text is required');
  let payload = { kind: payloadKind, text: payloadText };
  if (payloadKind === 'playbook') {
    const bound = typeof SchedulerHooks.normalizePlaybookPayload === 'function' ? SchedulerHooks.normalizePlaybookPayload(rawPayload) : null;
    if (!bound || !bound.ok) return schedulerFail((bound && bound.code) || 'playbook_invalid', (bound && bound.message) || 'choose a saved template and complete its inputs');
    payload = bound.payload;
  }
  // sourceRef:安静卡「稍后」建的那条 once reminder 用它指回收件箱行(M2 §3.5)。只留三个标量键。
  const rawSourceRef = (rawPayload.sourceRef && typeof rawPayload.sourceRef === 'object' && !Array.isArray(rawPayload.sourceRef)) ? rawPayload.sourceRef : null;
  if (rawSourceRef) {
    const inboxSeq = Number(rawSourceRef.inboxSeq);
    payload.sourceRef = {
      inboxSeq: Number.isSafeInteger(inboxSeq) && inboxSeq > 0 ? inboxSeq : 0,
      sessionId: schedulerCleanLine(rawSourceRef.sessionId, 64),
      kind: schedulerCleanLine(rawSourceRef.kind, 32),
    };
  }

  // ③ 目标。**仍然不接受 cwd / engineRoute**:cwd 在禁止键表里(绕过工作区表的唯一入口),
  // engineRoute 不给自由填 —— 127 波 2-ter 接上的是【档位】target.tier(S-a,值域 SCHEDULER_THREAD_TIERS,
  // 到点经管家那一条 applyThreadTier 落成 engineRoute);工作目录也不给填,改成每条任务在 Ruyi 根下
  // 自己固定一个文件夹(S-b,见 ⑦ 段的 workdir 与 13t schedulerPrepareThread)。管家关着时新线程的
  // 工作目录仍由 createSession 的既有回落决定(defaultWorkspace)。
  const rawTarget = (raw.target && typeof raw.target === 'object' && !Array.isArray(raw.target)) ? raw.target : {};
  const targetForbidden = schedulerFindForbiddenKey(rawTarget, 0);
  if (targetForbidden) {
    return schedulerFail('payload_forbidden_key', 'target must not carry ' + targetForbidden);
  }
  const targetMode = SCHEDULER_TARGET_MODES.includes(String(rawTarget.mode || '')) ? String(rawTarget.mode) : 'new-session';
  const target = { mode: targetMode };
  if (targetMode === 'existing-session') {
    const sessionId = schedulerCleanLine(rawTarget.sessionId, 64);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) {
      return schedulerFail('invalid_request', 'target.sessionId is required when target.mode is existing-session');
    }
    target.sessionId = sessionId;
  }
  // 170-10:由管家自己看一眼,不开线程(13s schedulerRunLook → 13t schedulerStewardLook)。不开线程,就没有新不新开、用哪一档可说。
  // 只在新建时给得上:已有的任务改不成它(13s 的 PATCH 去掉)。3.3 不认识这一格:照普通的 prompt 跑,下一次存盘就丢了。
  if (payloadKind === 'prompt' && targetMode === 'new-session' && rawTarget.steward === true) target.steward = true;
  // 「每次都新开」是用户自己选的:到点不问管家,直接新开。不带它的 new-session = 由管家安排(通常新开一条)。
  if (payloadKind !== 'reminder' && targetMode === 'new-session' && !target.steward && rawTarget.fresh === true) target.fresh = true;
  // 档位只在「prompt 载荷 + 每次开新线程」时有意义:既有线程有它自己的引擎,reminder 不起回合。
  // 其余情形【静默丢】,空值与值域外的值同样不落字段 —— 不带 tier 的任务与修前逐字节同形
  // (判据 ③:没有 tier 键,13s 也就不会去碰 engineRoute)。与权限档「越界回落跟随全局」同一口径。
  const wantedTier = schedulerCleanLine(rawTarget.tier, 16);
  if (payloadKind !== 'reminder' && targetMode === 'new-session' && !target.steward && SCHEDULER_THREAD_TIERS.includes(wantedTier)) {
    target.tier = wantedTier;
  }
  // reminder 不起回合,目标无意义 —— 归一成 new-session 但永远不会被用到(13s 的 reminder 分支不看它)。

  // ④ 自治。确认只属于这一条线程任务。载荷、目标和模板里的同名字段都不算。
  // 旧任务和仅给了档名的调用方仍跟随原规则。管家入口独立核实用户确认，不透传模型的授权字段。
  const rawAutonomy = (raw.autonomy && typeof raw.autonomy === 'object' && !Array.isArray(raw.autonomy)) ? raw.autonomy : {};
  const wantedMode = schedulerCleanLine(rawAutonomy.permissionMode, 32);
  const permissionMode = (wantedMode && wantedMode !== 'bypass' && wantedMode !== 'bypassPermissions') ? wantedMode : '';
  const confirmed = rawAutonomy.permissionMode === 'bypass' && rawAutonomy.fullAutoConfirmed === true
    && (payloadKind === 'prompt' || payloadKind === 'playbook') && rawTarget.steward !== true
    && (rawTarget.mode === undefined || rawTarget.mode === target.mode);
  const autonomy = confirmed ? { permissionMode: 'bypass', fullAutoConfirmed: true } : { permissionMode };

  // ⑤ 策略
  const rawPolicy = (raw.policy && typeof raw.policy === 'object' && !Array.isArray(raw.policy)) ? raw.policy : {};
  const policy = {
    onMissed: SCHEDULER_ON_MISSED.includes(String(rawPolicy.onMissed || '')) ? String(rawPolicy.onMissed) : SCHEDULER_DEFAULT_POLICY.onMissed,
    graceMinutes: schedulerClampInt(rawPolicy.graceMinutes, SCHEDULER_LIMITS.graceMinutesMin, SCHEDULER_LIMITS.graceMinutesMax, SCHEDULER_DEFAULT_POLICY.graceMinutes),
    maxRunsPerDay: schedulerClampInt(rawPolicy.maxRunsPerDay, SCHEDULER_LIMITS.maxRunsPerDayMin, SCHEDULER_LIMITS.maxRunsPerDayMax, SCHEDULER_DEFAULT_POLICY.maxRunsPerDay),
    timeoutMinutes: schedulerClampInt(rawPolicy.timeoutMinutes, SCHEDULER_LIMITS.timeoutMinutesMin, SCHEDULER_LIMITS.timeoutMinutesMax, SCHEDULER_DEFAULT_POLICY.timeoutMinutes),
    onFailure: SCHEDULER_ON_FAILURE.includes(String(rawPolicy.onFailure || '')) ? String(rawPolicy.onFailure) : SCHEDULER_DEFAULT_POLICY.onFailure,
  };

  // ⑥ 状态。**nextFireAt 在这里现算**:归一化是「洗净 + 定型」的唯一出口,让它同时算下一次,
  //    调用方就不可能落一条「有计划但没有下次」的任务(那条任务会永远不触发,而且看不出来)。
  const rawState = (raw.state && typeof raw.state === 'object' && !Array.isArray(raw.state)) ? raw.state : {};
  const enabled = rawState.enabled !== false;
  const nextMs = nextFireAt(schedule, now);
  const state = {
    enabled,
    lastFiredAt: schedulerCleanLine(rawState.lastFiredAt, 40),
    lastResult: SCHEDULER_OUTCOMES.includes(String(rawState.lastResult || '')) ? String(rawState.lastResult) : '',
    lastMode: SCHEDULER_FIRE_MODES.includes(String(rawState.lastMode || '')) ? String(rawState.lastMode) : '',
    nextFireAt: nextMs == null ? '' : new Date(nextMs).toISOString(),
    inFlightRunId: schedulerCleanLine(rawState.inFlightRunId, 64),
    consecutiveFailures: schedulerClampInt(rawState.consecutiveFailures, 0, 9999, 0),
    runsToday: {
      date: schedulerCleanLine(rawState.runsToday && rawState.runsToday.date, 10),
      count: schedulerClampInt(rawState.runsToday && rawState.runsToday.count, 0, 100000, 0),
      ...(rawState.runsToday && rawState.runsToday.told === true ? { told: true } : {}),   // 今天已经说过「到上限了」
    },
    ...(Number.isFinite(Date.parse(rawState.again?.at)) && Number.isFinite(rawState.again.dueMs) ? { again: { ...rawState.again } } : {}),   // 没跑成、过几分钟再来的那一次(13s schedulerTryAgain)
  };
  // once 已经过期(算不出 nextFireAt)且这是一条【新】任务 → 拒。改一条老任务时不拒:
  // 它可能只是想改标题,把一条跑完的 once 连带删掉不是用户的意思。
  if (!state.nextFireAt && !String(raw.id || '') && kind === 'once') {
    return schedulerFail('invalid_request', 'schedule.date/at is already in the past', 'already_past');
  }
  // 第二轮工具走查(F15):【新建】的 cron 扫满五年也没有下一个时点(`0 0 31 2 *`:2 月没有 31 号)—— 修前照单全收,
  // 落一条 nextFireAt:'' 的任务,界面上它「开着」、工具回 ok,实际永远不会触发(而且看不出来)。once 过期那一支
  // 早就拒了,这里补上同一类的 cron。同样只拒新建(带 id 的是装载 / PATCH 老任务,不能因为这条把用户存量任务连带删掉)。
  if (!state.nextFireAt && !String(raw.id || '') && kind === 'cron') {
    return schedulerFail('invalid_request', 'schedule.expr never fires (no matching day within the next 5 years, e.g. "0 0 31 2 *": February has no 31st); fix the expression', 'invalid_cron');
  }

  const idRaw = String(raw.id || '');
  const task = {
    schema: 1,
    id: /^[A-Za-z0-9_-]{1,64}$/.test(idRaw) ? idRaw : '',   // 空 = 由 13s 用 makeId 补(纯函数不造随机)
    title,
    createdAt: schedulerCleanLine(raw.createdAt, 40) || nowIsoText,
    updatedAt: nowIsoText,
    createdBy: SCHEDULER_CREATORS.includes(String(raw.createdBy || '')) ? String(raw.createdBy) : 'user',
    revision: schedulerClampInt(raw.revision, 0, 1000000000, 0),
    schedule,
    payload,
    target,
    autonomy,
    policy,
    state,
  };
  // ⑦ 这条任务自己固定的工作文件夹(127 波 2-ter S-b)。**服务端自有字段**:只由 13t 的 prepareThread
  //    在首次触发时写进内存副本,这里负责把它【从盘上 / 从 current】原样带过去(装载与 PATCH 都经本函数)。
  //    **一切外部入参入口都必须在喂进来之前剥掉它**:HTTP 新建(13s)剥 body.workdir、PATCH 只合并
  //    白名单键、管家工具(13t)逐字段构造 —— 模型与 API 调用方永远写不进来。它不是 cwd 的另一个名字:
  //    到点时 13t 仍要拿工作区候选表核一遍(不在表里就重新派生),所以盘上被人手改过也越不过那张表。
  //    空值不落字段:管家关着、或还没触发过的任务与修前逐字节同形。
  const workdir = schedulerCleanLine(raw.workdir, SCHEDULER_WORKDIR_CHARS);
  if (workdir) task.workdir = workdir;
  return { ok: true, task };
}
