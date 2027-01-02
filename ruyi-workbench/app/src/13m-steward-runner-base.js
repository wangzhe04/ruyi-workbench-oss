// ============================================================================
// 第 117 波 T2(32 号文 §5「13h-steward-runner.js 2522 行」):管家回合运行器的共享底座。
//
// 落点(transport 层,manifest 中位于 13g-steward.js 之后、13n-steward-arbiter.js 之前)。
// T2 拆分:原 13h-steward-runner.js 已 2522 行 —— 比 T1 拆之前的 13g 还长,而 31 号文七轴的
// 回合层改动(污染打标、代答/代批、通知)全要往它里面加。按「谁被谁引用」把它拆成六个
// 文件,拼接顺序即依赖方向,零新增前向边:
//   · 13m-steward-runner-base.js —— 六个文件都要用的共享面:落盘面常量、回合层数值口径、
//     自理动作与到访摘要的文本表、可由 actions 执行的写工具白名单、运行时内存态
//     stewardRunnerRuntime、停机/唤醒/中止,以及管家会话单例(引擎解析 + 懒创建);
//   · 13n-steward-arbiter.js —— 116h 线程间仲裁(并发位 / 同 cwd 写锁 / 预算 / 可解释的排队 / 饥饿提升)。
//     它排在提示词之前,因为总览行与递话通道都要读它的等待原因(stewardArbiterWait);
//   · 13o-steward-runner-prompt.js —— 提示词装配(记忆块 / 线程摘要 / 总览 /
//     两个分叉入口)与 {say,acts,actions,why} 输出契约解析;
//   · 13p-steward-runner-actions.js —— actions 执行与降级、116-2b 确定性自理动作、id 人话化、
//     熔断、收件箱消息装配;
//   · 13q-steward-runner-turn.js —— 回合入口 runStewardTurn、收件箱去抖驱动、到访与归档、
//     117l D2 递话通道、117l D7 线程分档落盘、acts 落定;
//   · 13h-steward-runner.js —— 两个「够不着才落在这里」的工具实现(thread_prioritize /
//     thread_stop)、三条路由、运行器状态与 StewardHooks 注册表(排在最后:注册表要引用
//     上面五个文件里的实现,排在后面才是后向边)。
// 本次拆分是【纯搬家】:所有函数体逐字节不变,新写的只有各文件的头部注释。
//
// 依赖纪律(§11.3「不得新增前向边」):本文件只引用拼接顺序在它之前的模块符号
// (00/01/02/04/06b/06i/08/09/10/13e/13g 族 …),全部后向边;它自己的符号只被排在它之后的
// 管家运行器族文件与 14-main.js 的 e2e 导出面引用,同样是后向边。
// ============================================================================
// ── 落盘面(唯一新增:到访归档;已登记进 durable-state-inventory)────────────────────────────────
const STEWARD_VISITS_DIR = 'visits';
const STEWARD_VISIT_SCHEMA = 1;
const STEWARD_VISITS_KEEP = 200;              // 归档文件保留个数(超出从最旧删起)

// ── 回合层数值口径(§11.2)────────────────────────────────────────────────────────────────────
const STEWARD_INBOX_EVENTS_PER_TURN = 30;     // 一个收件箱回合最多带 30 条事件
const STEWARD_INBOX_EVENT_CHARS = 400;        // 每条事件 ≤400 字
// 117s-H1(27 号文 §11.13.3):事件行仍是那 400 字的标题行,交付正文另起一个【受预算的引用块】
// 跟在它后面 —— 于是模型不必再花一次 steward_thread_read 配额去读它自己刚被通知的那份交付。
const STEWARD_INBOX_DELIVERABLE_CHARS = 4000; // 单条交付正文在收件箱消息里的上限
const STEWARD_INBOX_MESSAGE_CHARS = 12000;    // 一条收件箱消息的总预算(标题行永不丢,正文从最旧的丢起)
const STEWARD_MEMORY_BLOCK_CHARS = 3000;      // 记忆块 ≤3000 字符
// 128h-J12:被否决条目在提示词里自带一份【独立】预算,排在生效清单之后。不与上面那 3000 字共用:
// 那是「按这些办」的清单,这是「别再写回去」的清单,后者挤掉前者就本末倒置了。8 条够用 ——
// 否决是个罕见动作,真到了几十条,模型要的是最近否的那几条,不是全表。
const STEWARD_MEMORY_VETOED_BLOCK_CHARS = 600; // 否决清单 ≤600 字符
const STEWARD_MEMORY_VETOED_MAX = 8;           // 否决清单最多 8 条(按 updatedAt 取最近的)
// 117y-S1(27 号文 §11.18.2):原来这里只有一个 say 上限常量(600),它同时扮演两个角色 ——
// 06b 输出契约里写给模型看的「≤600 字」,和 13o 解析时那把裸 slice。用户第十一轮拍板:
// 「得保证话能说全,不要硬截…通过提示词去约束说的话长度」。于是两个角色拆开:
//   · TARGET  = 600  —— 只说给模型听的目标(06b 输出契约那一行)。**运行期不再据此裁剪。**
//   · CEILING = 4000 —— 只防病态载荷(尤其 13o 那条 JSON 解析失败的兜底会把整份原始模型输出
//     灌进来)。约为目标的 6.7 倍,守规矩的回复永远碰不到;触到了也走 06i 的
//     stewardTrimSayAtSentence 在句末标点处切并明说,不裸切。
// 旧名直接删掉而不留别名:全仓消费方只有 13o 的那两处(其余命中全是生成物
// module-contracts.json / module-dependency-graph 与 27 号文的病灶描述),不存在被静默改语义的第三方。
const STEWARD_SAY_CEILING = 16000;             // say 的病态载荷天花板(触顶按句界裁剪并明说)
const STEWARD_WHY_MAX = 400;
const STEWARD_ACT_LABEL_MAX = 12;             // 按钮文字 ≤12 字
// 107-S1 ④(46 号文 §5 ⑦b H1):confirm 族(改设置 / 改技能 / 给线程开桌面)的按钮【另有一个天花板】。
// 12 字是「按钮上写用户要做的那件事」的预算,装不下「改设置:permissionMode=auto」—— 而这一族的整个修法
// 就是「按钮上必须写清要改哪个键、改成什么」,不能让模型自己命名它。32 字够一条「键=值」,
// 多于一个键时按钮只写第一个键＋「等 N 项」,整份清单在确认面板里逐条列(值另有 40 字的裁剪)。
// 只对这一族生效:其余 act 的标签口径与预算逐字节不变。
const STEWARD_ACT_CONFIRM_LABEL_MAX = 32;     // confirm 族按钮文字 ≤32 字(要写得下「键=值」)
const STEWARD_ACT_CONFIRM_VALUE_CHARS = 40;   // 确认面板里每个值的裁剪长度
const STEWARD_ACTS_MAX = 6;                   // 一次回合按钮 ≤6 个(前端同一个数,按线程分组画);修前这里 3、前端 2,第三枚被悄悄丢掉
const STEWARD_DEBOUNCE_MS = 5000;             // 收件箱去抖窗口
// 116-4(27 号文 §11.7 第 2 项「速查闭环」):速查线程的答案是【用户正在等的那一句】。让它也压满
// 5 秒去抖,用户的体感就是「问一次要等两趟」。带 quick:true 的 done 行把本次去抖压到 0,其余事件
// 仍走 5 秒 —— 它们是通知,不是有人正等着的答案。
const STEWARD_QUICK_DEBOUNCE_MS = 0;          // 速查答案:不去抖,立刻起回合
// 2026-10(智能自动的应答速度):队列里有【线程正卡在上面等】的权限/提问待决时,去抖压到 1 秒。
// 那条线程此刻停着,5 秒去抖加上轮询间隔是「管家代批要等半分钟」的大头;1 秒仍够把同一阵涌来的
// 几条待决并成一个回合(真机里一个回合内连发的工具请求彼此相隔远小于 1 秒)。其余通知照旧 5 秒。
const STEWARD_BLOCKING_DEBOUNCE_MS = 1000;
// 2026-10(用户:「用户在看提问、权限,管家被立刻唤醒也不要插手」):用户正看着的那几条待决,回合排空器先扣在
// 回合队列外(13q stewardHoldViewedEvents),每 5 s 拿当时的在场重判一次;扣着的条数有上限(老的先丢 —— 丢的
// 只是「管家替你处理」的那次机会,收件箱里的那一行与安静卡都还在)。
const STEWARD_VIEW_RECHECK_MS = 5000;
const STEWARD_VIEW_HELD_MAX = 200;
const STEWARD_PENDING_LIST_MAX = 200;         // 到访返回的待决列表上限。页面先画几条、写「还有 N 条」,所以这里不能悄悄截短
const STEWARD_TURN_WINDOW_MS = 60 * 60 * 1000; // 每小时回合上限的滑动窗口
const STEWARD_TURN_DAY_MS = 24 * 60 * 60 * 1000; // 回合时间戳表只保留 24 小时(state 的 day 口径同源)
// 117l D3(§11.9;用户第四轮走查第 6 条「为啥输出完了还显示『在忙上一件』;要能让用户连续发消息」):
// 用户回合撞用户回合时【真】排队等前一个收尾的上限。修前是一发 Promise.race(15s) 之后【不复查】,
// 超时就带着一个还在写正文的回合再开一个 —— 两个回合同时写管家会话正文,后一条把前一条盖掉。
const STEWARD_USER_QUEUE_WAIT_MS = 5 * 60 * 1000;
// ── 116-2b 自理动作(§3.3 自理清单的【真实执行】)──────────────────────────────────────────
const STEWARD_SELF_SERVE_ATTEMPT_MAX = 2;    // 同一目标连续 2 次自理动作后仍失败 -> 停自动、只提议
const STEWARD_SELF_SERVE_RETRY_WINDOW_MS = 60 * 60 * 1000; // 同一目标本小时只自动重试一次
// 自动续跑不设连续次数上限；计划与工具结果连续无变化才停。停止、权限、用户预算仍有效。
const STEWARD_CONTINUE_FRESH_MS = 6 * 60 * 60 * 1000;   // 上次自动续跑过去这么久,再遇到没做完就当全新的一次,账从 0 数
const STEWARD_INTERRUPTED_PROMPT = '工作台重启过,你派出的子代理被打断了。请先看它们各自做到哪一步,再接着把任务做完。';
const STEWARD_CONTINUE_PROMPT = '请继续完成上一个未完成的任务。';   // 与前端「继续」横幅发的那一句同文(chat.resume.prompt)

// ── 可由 actions 执行的写工具 -> StewardHooks 实现键。白名单即闸门:不在表里的工具名一律拒绝
//    (读类工具没有出现在这里的理由 —— 模型要读就自己在回合里调工具,不该经 actions 绕一圈)。
// ── 125-P1(42 号文 §1 ②):失败的原因与下一步,由工作台给,不由模型编 ────────────────────────
// 取证:`errorClass` 在 13o(提示词)、13p(动作)、13m(共享面)与整个管家前端里 grep 零命中 ——
// 它唯一的去处是收件箱事件那句摘要里的一个括号,于是模型看见的是 `会话第 3 回合失败(idle_timeout)`
// 这串原始机器词,「这是什么意思、该怎么办」全靠它自己编。而工作台自己有一张写好了「下一步」的
// 表(06 的 ERROR_CLASSES,已经上 /api/status 给 2.0 的错误卡用),就在隔壁。
//
// 本函数是管家侧唯一的取话口:查既有表,查不到就【如实说未知】并把原词带上 —— 不许在这里
// 编第二套解释,也不许把不认识的类悄悄说成「执行失败」(那是把不知道说成知道)。
// 返回 '' 表示这条事件根本没带类别(不是「不知道」,是「没这回事」),调用方据此整段不出现。
// 「类名:细节」形的类(定时任务的 may_have_executed:empty_reply)整词查不到时按冒号前的类名再查一次,仍是同一张表。
function stewardFailureExplain(errorClass) {
  const raw = stewardSanitizeText(errorClass);
  if (!raw) return '';
  const has = key => Boolean(ERROR_CLASSES) && Object.prototype.hasOwnProperty.call(ERROR_CLASSES, key);
  const key = has(raw) ? raw : raw.split(':')[0];
  const row = key && has(key) ? ERROR_CLASSES[key] : null;
  // 「表里没这一条」与「表里有但没写人话」是同一件事:我们说不出它是什么。合成一个出口,
  // 于是这句话在全仓只有一种写法(静态锁 ⑧f 按「恰一处」数它)。
  const zh = row ? stewardSanitizeText(row.zh) : '';
  if (!zh) return `未知类别(${raw})`;
  const next = row ? stewardSanitizeText(row.next) : '';
  return next ? `${zh} · 下一步:${next}` : zh;
}

// 落点说明:本函数原想放在 06i(管家纯函数都住那儿),但 06i 排在 06 之前 —— 06/07/09/10/13* 都依赖
// 06i,让 06i 反过来读 06 的 ERROR_CLASSES 会造出一圈循环边(依赖图 --check 当场报了 7 条)。
// 于是落在 13m 这个「管家运行器共享面」:它本来就是回合层文本表的家,读 06 是干净的后向边。
const STEWARD_ACTION_HOOKS = Object.freeze({
  steward_thread_new: 'threadNew',
  steward_thread_continue: 'threadContinue',
  steward_thread_rename: 'threadRename',
  // 129e:它在非 auto 档一定回 propose_required -> 被降级成一枚按钮 -> 用户按下走这张表找实现。
  // 不进表 = 「管家提了『换个目录』,按下去报 not_allowed」(静态锁 ①e 正是为这个坑立的)。
  steward_thread_workspace: 'threadWorkspace',
  steward_thread_prioritize: 'threadPrioritize',   // 116h:§8.10 看板每行的「提升优先级」按钮
  steward_decide: 'decide',
  steward_run_action: 'runAction',
  steward_thread_stop: 'threadStop',               // 117m-A4:线程级停止(不在表里 = 按钮按下去 4xx)
  // 2026-10 工具走查:插话补充在无人值守时也过 relay + 权限档两道闸,会回 propose_required → 进表(①e)。
  steward_thread_note: 'threadNote',
  steward_quick_ask: 'quickAsk',   // 模型常把「先看一眼」写进 actions 而不是直接调用;修前这一步没办成,屏上还露出工具内部名
  steward_memory_write: 'memoryWrite',
  steward_memory_veto: 'memoryVeto',
  steward_thread_memory_set: 'threadMemorySet',
  steward_agreement: 'agreement',                    // 170-6:用户定下的事,按下按钮才收;记一条照样要核对引的话
  // 116-2e:两个「须确认」的写工具。它们在模型回合里一定回 propose_required(ctx 里没有
  // userPressed),被 stewardDowngradeActions 降级成一个按钮;用户按下那个按钮走
  // POST /api/steward/act,那条路径才置 ctx.userPressed = true。
  steward_config_set: 'configSet',
  steward_skill_toggle: 'skillToggle',
  // 117z-E2b 提交①(27 号文 §11.21.7 债 ①):线程权限。E-手① 时它只降档、从不 propose_required,
  // 不进表没关系;E-手② 给它加了 capabilities.desktop,desktop:true 在【任何】档位都回 propose_required
  // -> 被降级成按钮 -> 用户按下去经这张表找实现;不在表里 = 13q 查不到 -> not_allowed 4xx,
  // 生产形状是「管家说要开桌面,按钮出来,按了报错」。与 config_set / skill_toggle 同一个「须确认」
  // 模具:只有 13q 那条路置 ctx.userPressed = true,13k 只在 desktop:true 那一支上读它。
  steward_thread_permission: 'threadPermission',
  // 124 走查(用户 2026-09-15 真机:「就按这个排」按下去 —— 没做成: steward_schedule_create
  // 不能作为 act 执行)。123-M2 新增六个定时任务工具时登记了 schema(13f)/handler(12)/tier 与
  // pack(07)【三处】,漏了这第四处 —— 而 create 与 delete 自己在无人值守时就回 propose_required,
  // 被 stewardDowngradeActions 降级成按钮,按下去必然 not_allowed。**同一个坑这是第三次**
  // (thread_stop 117m-A4、thread_permission 117z-E2b),所以这一刀连带加了一把机械锁:
  // steward-tools.static ①e —— 实现里会回 propose_required 的管家工具必须在本表里。
  // 五个【写类】都进表(list 是只读,按表头那条纪律「读类工具没有出现在这里的理由」不进):
  // pause/resume/run_now 不回 propose_required,锁不要求它们,但模型照样能把它们提成一枚按钮
  // (acts 不经这张表过滤),不进表就是同一种「按了报错」。
  steward_schedule_create: 'scheduleCreate',
  steward_schedule_pause: 'schedulePause',
  steward_schedule_resume: 'scheduleResume',
  steward_schedule_run_now: 'scheduleRunNow',
  steward_schedule_delete: 'scheduleDelete',
});

// 话里提到工具时的叫法(中 / 英):13p stewardPlainToolNames。
const STEWARD_PLAIN_TOOL_NAMES = Object.freeze({
  steward_thread_status: ['线程状态', 'thread status'], thread_read: ['线程原文', 'the thread text'], threads_search: ['线程搜索', 'thread search'],
  steward_runs_status: ['班组进度', 'crew progress'], steward_thread_new: ['新开线程', 'a new thread'], steward_thread_continue: ['递话', 'a message to the thread'],
  steward_quick_ask: ['速查', 'a quick check'], steward_decide: ['代你答复', 'an answer for you'], steward_self_status: ['自查', 'a self-check'],
  steward_config_get: ['查看设置', 'the settings'], steward_config_set: ['改设置', 'a settings change'], steward_memory_search: ['记忆', 'memory'], steward_agreement: ['说好的事', 'the list of what was agreed'],
  steward_schedule_list: ['定时任务清单', 'the schedule list'], orchestrate_agents: ['子代理编排', 'helper agents'],
});
const STEWARD_PLAIN_STATES = Object.freeze({ succeeded: '成功', failed: '失败', stopped: '已停', running: '运行中', interrupted: '已中断', partial: '部分完成', pending: '等待中' });

// 降级成按钮时的人话标签(§8.4「话＋一行按钮」:按钮上写用户要做的那件事,不写工具名)。
const STEWARD_DECIDE_LABELS = Object.freeze({ allow: '允许', deny: '拒绝', approve: '批准', reject: '驳回', answer: '回答' });
const STEWARD_RUN_ACTION_LABELS = Object.freeze({ pause: '暂停', resume: '继续', stop: '停止', retry_node: '重试', steer_node: '插话' });
const STEWARD_TOOL_LABELS = Object.freeze({
  steward_thread_new: '新开线程', steward_thread_continue: '接着办', steward_thread_rename: '改标题',
  steward_thread_workspace: '换工作目录',
  steward_memory_write: '记下', steward_memory_veto: '别记', steward_thread_memory_set: '改这条线程的记忆', steward_agreement: '改清单',
  steward_thread_prioritize: '插到最前',
  steward_thread_stop: '暂停这条线程',                            // 117m-A4
  steward_thread_note: '补一句', steward_quick_ask: '开线程去查',
  steward_config_set: '改设置', steward_skill_toggle: '改技能',   // 116-2e
  // 117z-E2b 提交①:这是行动流水与兜底用的总称;真正降级成按钮的只有 capabilities.desktop === true
  // 那一支,13o 的 stewardActLabel 按 args 把它写成「给它开桌面」(按钮上写用户要做的那件事,§8.4)。
  steward_thread_permission: '改线程权限',
  // 124 走查:降级按钮与 ※ 脚注上写用户要做的那件事,不吐 steward_schedule_* 这些内部 id。
  steward_schedule_create: '排上', steward_schedule_pause: '先停一停', steward_schedule_resume: '继续排',
  steward_schedule_run_now: '现在就跑一次', steward_schedule_delete: '删掉这条定时',
});
// 英文那句「没办成的有这几件」用(13p stewardFailedActionNote);按钮与回执由页面自己按工具起英文名。
const STEWARD_TOOL_LABELS_EN = Object.freeze({
  steward_thread_new: 'open a thread', steward_thread_continue: 'carry on', steward_thread_rename: 'rename it', steward_thread_workspace: 'change its folder',
  steward_memory_write: 'remember it', steward_memory_veto: 'not remember it', steward_thread_memory_set: 'change what this thread remembers', steward_agreement: 'change the list of what was agreed', steward_thread_prioritize: 'move it to the front', steward_thread_stop: 'pause this thread',
  steward_thread_note: 'add a word', steward_quick_ask: 'look it up in a thread', steward_config_set: 'change a setting', steward_skill_toggle: 'change the skills', steward_thread_permission: 'change its permission',
  steward_schedule_create: 'schedule it', steward_schedule_pause: 'pause the scheduled task', steward_schedule_resume: 'resume the scheduled task', steward_schedule_run_now: 'run it now', steward_schedule_delete: 'delete the scheduled task',
  steward_decide: 'answer the pending request', steward_run_action: 'act on the crew run',
});
// 同一句里的原因:服务端那句是中文时,按码说一句英文的;没有登记的不说(不编)。
const STEWARD_FAILED_EN = Object.freeze({
  invalid_request: 'some details were missing or not allowed', not_found: 'it is not there any more', invalid_target: 'that thread cannot take it', outside_workspace: 'that folder is not one of the work folders',
  'steward.busy': 'it is busy at the moment', 'steward.queued': 'it is still waiting in the queue', not_running: 'it is not running', no_agent_run: 'there is no crew at work in it', not_changed: 'it is like that already',
  seated_by_user: 'you are in that thread yourself', already_sent: 'it had been sent already', relay_failed: 'it may not have arrived, please look at the thread', version_conflict: 'it had changed in the meantime', delivery_changed: 'it had changed in the meantime',
  quota_exceeded: 'a limit is reached', capacity_exceeded: 'a limit is reached', budget_exceeded: 'a limit is reached', hourly_cap: 'a limit is reached', 'scheduler.capacity_exceeded': 'there are too many scheduled tasks',
  'scheduler.disabled': 'scheduled tasks are switched off', 'scheduler.unavailable': 'the list of scheduled tasks cannot be read at the moment', attachment_missing: 'the attachment cannot be passed on, please add it again', attachment_protected: 'a protected picture cannot be passed on',
  attachment_channel_unsupported: 'the thread cannot take attachments at the moment', scope_requires_thread: 'that is set in the thread itself',
});

// ────────────────────────────────────────────────────────────────────────────
// 运行时状态。全部【只在内存】—— 管家的持久化面只有 13g 登记的四个 + 本切片的 visits 归档,
// 到访状态从 170-7 起单独落盘(13i1 的 visit-v1.json):重启不算你离开过,也不再从箱子的第一条数起。
// ────────────────────────────────────────────────────────────────────────────
const stewardRunnerRuntime = {
  conversationGeneration: 0,
  visit: stewardSeen,   // 170-7:你上次在是什么时候、这一次从哪里开始(13i1)
  turns: [],            // 已跑回合的时间戳(ms),滑动窗口用
  noProgress: 0,        // 连续零进展的收件箱回合数
  inflight: null,       // { kind:'user'|'inbox', promise, controller, cancelled, events, settled }(settled = 这一批已经处理完,不再排回去)
  queue: [],            // 待处理的收件箱事件(抢占时回排在这里)
  taken: [],            // 排空器刚从队里取走的那一批(认领槽位之前它既不在队里、也不在 inflight 里;170-3 数「还等着的」时要算上)
  viewHeld: [],         // 2026-10:用户正看着的待决,先不起回合(见 STEWARD_VIEW_RECHECK_MS)
  viewHeldTimer: null,
  inboxStuck: false,    // 3.2:上一次收件箱回合没成(模型连不上、预算到顶),队里的都得等;见 13q stewardQueuedWork
  failedBy: '',         // 最近一次没成是因为什么(13q stewardRequeueFailedInboxBatch 的 reason):页面那一行只在模型没答上来时说「连不上」
  suspects: [],         // 模型不接受的那一批,正对半拆开找是哪一条(13q stewardNoteRefusal)
  alone: new Set(),     // 单独试过一次、没成的那几条;别的先走
  worked: 0,            // 这个进程里成过几个管家回合(用户的话也算):拿它判断「模型本身是通的」
  retryAt: 0,           // 170-4:收件箱回合没成之后,下一次尝试的时刻(0 = 没在等);见 13q stewardScheduleInboxDrain
  debounceTimer: null,
  debounceMs: -1,       // 116-4:当前那个定时器排的是多久(用来判「该不该重排成更快的」)
  lastReply: null,      // 最近一次 steward_reply 的精简副本(供 /api/steward/state)
  circuit: null,        // 最近一次触发的熔断 { kind, at, detail }
  stopped: false,       // 一键停机:停轮询的同时停回合队列
  // 116-2b:自理动作的每目标账。targetKey = sessionId|runId。只在内存(进程重启 = 重新开始数;
  // 与 §11.1 第 7 项「重启即新到访」同一立场:重启后第一次仍值得试一次,连着失败才该停手)。
  selfServe: new Map(),  // targetKey -> { attempts, lastRetryAt, lastActionAt }
  // 「没做完就续一轮」的每线程账:sessionId -> { count, doneAt, turnSeq, at }。count = 连续自动续跑次数;
  // doneAt = 上次续跑那一刻计划已完成的步数(下一次到访拿它判「计划有没有往前走」);turnSeq = 续跑前的回合号。
  // 只在内存,与上面 selfServe 同一立场(重启即重新数)。线程恢复正常收工时删除该条。
  continueUnfinished: new Map(),
};

// ────────────────────────────────────────────────────────────────────────────
// 处理到第几条(170-3)。箱子把每件事都留在盘上,可哪几件管家已经处理过,修前只在内存里:重启之后,它看到过的提问、
// 交接过来的线程、已经收工的回合还躺在文件里,却再也没人去看一眼。
//   upTo  —— 到这一条为止全部处理完;
//   done  —— 比它新、但也处理完了的那几条(失败的一批、用户正看着的提问会等着,后来的先过去);
//   start —— 写下这份记录的那一次程序启动。13i 把同一个值写进游标文件;旧版本(3.3)不认识它,重写游标时会丢掉,
//            于是游标里没有这一格 = 第一次升级,或者中间用过旧版本 —— 那时这份记录说的已经不是实情,从当前位置开始,不翻旧账。
// 坏了也是从当前位置开始;只是这一刻被别的程序占着(杀毒、备份),就等下一拍再读,那之前一条也不算处理过。里面只有数字和时间,没有用户的话。
// 处理完才写。断电正好落在「动作做完了、还没写下」中间时,靠对话里那条盖了章的答复认出来(13q stewardToldBefore),不重来一次。
// ────────────────────────────────────────────────────────────────────────────
const STEWARD_HANDLED_FILE = 'handled-v1.json';
const STEWARD_HANDLED_DONE_MAX = 2000;                    // 同时等着的再多也只记这么多条;超出时从最旧的放弃,水位往前走
const STEWARD_REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;     // 重启后只补 24 小时以内、最多 200 条
const STEWARD_REPLAY_MAX = 200;
const stewardReplayRank = row => (row.kind === 'adopted' || row.kind === 'needs_you' ? 0 : row.kind === 'done' ? 2 : 1);   // 装不下时先留谁:用户交来的和在等答复的、出了事的、做完的
const STEWARD_PROGRAM_START = makeId('start');
const stewardSeqOf = evt => { const seq = Number(evt && evt.inboxSeq); return Number.isSafeInteger(seq) && seq > 0 ? seq : 0; };
const stewardHandledStore = DurableJsonStore.create({
  id: 'steward-handled', file: () => path.join(stewardDir(), STEWARD_HANDLED_FILE), schemaVersion: 1,
  strictRead: true, cache: false, quarantine: false,      // 读不动与「没有」要分得开;值在 stewardHandled 里,不另缓存一份
  defaultValue: () => ({ schema: 1, start: '', upTo: 0, done: [] }),
  validate: value => typeof value.start === 'string' && Number.isSafeInteger(value.upTo) && value.upTo >= 0
    && Array.isArray(value.done) && value.done.every(seq => Number.isSafeInteger(seq) && seq > value.upTo),
});
const stewardHandled = {
  opening: null,        // 读记录的那一次(读成了就只读一次)
  opened: false,
  recovered: [],        // 这次启动时按线程找回来的那几件(没有号码);箱子晚些才读成时,拿它认出同一件事
  caughtUp: false,      // 重启前没处理的已经排回队列(13q stewardCatchUpAfterStart);在那之前水位不动,免得越过它们
  upTo: 0,
  done: new Set(),
};
async function stewardReadHandled() {                      // null = 坏了;被别的程序占着就抛,下一拍再来
  for (let attempt = 0; ; attempt++) {
    try { return await stewardHandledStore.read(); }
    catch (error) {
      const held = STORAGE_READ_TRANSIENT.has(String(error && error.code));
      if (held && attempt < 3) { await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1))); continue; }
      logEvent({ kind: 'steward_handled_unreadable', held, code: String((error && error.code) || (error && error.name) || '').slice(0, 60) });
      if (held) throw error;
      return null;
    }
  }
}
async function stewardSaveHandled() {
  const handled = stewardHandled;
  try {
    await stewardHandledStore.write({ schema: 1, start: STEWARD_PROGRAM_START, at: nowIso(), upTo: handled.upTo, done: [...handled.done].sort((a, b) => a - b) });
    stewardRuntime.programStart = STEWARD_PROGRAM_START;   // 记录在盘上了,游标才写上这一格(下一拍):反过来的话,断在两者之间就会拿一份过期的记录当真
    return true;
  } catch (error) {
    logEvent({ kind: 'steward_handled_not_saved', code: String((error && error.code) || (error && error.message) || '').slice(0, 100) });
    return false;                                          // 下一次处理完再写;写不下去只是重启后可能多看一遍
  }
}
function stewardOpenHandled() {
  return stewardHandled.opening ??= (async () => {
    const handled = stewardHandled, present = Math.max(0, stewardRuntime.loadedSeq);
    const saved = stewardRuntime.programStart ? await stewardReadHandled() : null;
    const known = Boolean(saved && saved.start);
    handled.upTo = known ? Math.min(saved.upTo, present) : present;   // 箱子被换回旧的一份时,后来的号码会重新用到:夹到箱子现在的最后一条
    if (known) for (const seq of saved.done) if (seq <= present) handled.done.add(seq);
    for (const seq of handled.done) if (seq <= handled.upTo) handled.done.delete(seq);
    handled.opened = true;
    await stewardSaveHandled();
  })().catch(error => { stewardHandled.opening = null; throw error; });
}
// 此刻还等着管家的那些条(排着队的、用户正看着先扣下的、正在处理的)。
function stewardWaitingSeqs() {
  const { queue, viewHeld, taken, inflight } = stewardRunnerRuntime, settled = inflight && inflight.settled ? inflight.events : null;
  return [...queue, ...viewHeld, ...(taken === settled ? [] : taken), ...((!settled && inflight && inflight.events) || [])].map(stewardSeqOf).filter(Boolean);
}
// 这几条处理完了。同一条又排回队里的(13q 点名要它再表一次态)不算。
async function stewardNoteHandled(events) {
  await StewardHooks.agreementsTold?.(Array.isArray(events) ? events : []).catch(() => {});   // 170-6:没有号码的那一种:说好的事到日子了,或「先别动」收掉了
  if (stewardRuntime.loadedSeq < 0) return;                // 这个进程没有装载过收件箱,没有「第几条」可言
  const handled = stewardHandled;
  const seqs = (Array.isArray(events) ? events : []).map(stewardSeqOf).filter(Boolean);
  if (!seqs.length) return;
  for (const seq of seqs) { handled.done.add(seq); stewardRuntime.unheard.delete(seq); stewardRuntime.refusedStarts.delete(seq); }
  try { await stewardOpenHandled(); } catch { return; }    // 记录这一刻读不到:先记在内存里,读得到了一起写
  const waiting = stewardWaitingSeqs();
  for (const seq of waiting) handled.done.delete(seq);
  const open = [...waiting, ...stewardRuntime.unheard];
  if (handled.caughtUp) handled.upTo = Math.max(handled.upTo, open.length ? open.reduce((a, b) => Math.min(a, b)) - 1 : [...handled.done].reduce((a, b) => Math.max(a, b), 0));
  if (handled.done.size > STEWARD_HANDLED_DONE_MAX) handled.upTo = Math.max(handled.upTo, [...handled.done].sort((a, b) => a - b).at(-STEWARD_HANDLED_DONE_MAX) - 1);
  for (const seq of handled.done) if (seq <= handled.upTo) handled.done.delete(seq);
  await stewardSaveHandled();
}
// 收到了、没处理的那些行(重启后补的就是它们);old 是其中超过 24 小时、不再翻出来的。定时任务写的行只补它自己标了 wake 的:到点提醒是给人看的,
// 不叫醒管家。这里不按条数截:先看还算不算数,再截(13q stewardCatchUpAfterStart)。
async function stewardUnhandledRows(now = Date.now()) {
  const handled = stewardHandled;
  const waiting = (await stewardReadInboxRows())
    .filter(row => stewardSeqOf(row) > handled.upTo && !handled.done.has(stewardSeqOf(row)) && (row.kind !== 'reminder' || (row.payload && row.payload.wake === true)))
    .sort((a, b) => stewardSeqOf(a) - stewardSeqOf(b));
  const recent = row => Date.parse(row.at) >= now - STEWARD_REPLAY_WINDOW_MS;
  return { rows: waiting.filter(recent), old: waiting.filter(row => !recent(row)) };
}

// 两种停,差别只在还排着的那些事:
//   用户按了「停」 —— 就此放下(一直如此),重启也不翻出来;没做完的线程照旧由启动时的恢复检查看。
//   程序要关了(closing:关窗口、装更新、Ctrl+C,13ax 与 13 的两条收尾)—— 谁也没说不要它们:队原样留着、一条都不记成处理过,
//   下次启动接着来。队不清空是要紧的:正在收尾的那一回合还会写一次「处理到第几条」,清空了它就会越过还等着的那几条。
function stewardStopRunner({ closing = false } = {}) {
  stewardRunnerRuntime.stopped = true;
  if (stewardRunnerRuntime.debounceTimer) { clearTimeout(stewardRunnerRuntime.debounceTimer); stewardRunnerRuntime.debounceTimer = null; }
  const inflight = stewardRunnerRuntime.inflight;
  if (closing) void stewardSaveSeen(); else { stewardWorksAgain('model'); stewardWorksAgain('hourly'); stewardStandsStill('stopped'); }   // 排着的事就此放下,再停着就只因为你按了停
  if (closing) {
    if (inflight) { inflight.cancelled = 'stopped'; stewardAbortInflight(inflight); }
    return { ok: true, stopped: true };
  }
  const dropped = [...stewardRunnerRuntime.queue, ...stewardRunnerRuntime.taken, ...((inflight && inflight.events) || [])];
  stewardRunnerRuntime.queue = [];
  stewardRunnerRuntime.suspects = [];
  stewardRunnerRuntime.alone.clear();
  stewardRunnerRuntime.taken = [];
  if (inflight) {
    inflight.cancelled = 'stopped';
    inflight.settled = true;
    stewardAbortInflight(inflight);
  }
  void stewardNoteHandled(dropped);
  return { ok: true, stopped: true };
}
function stewardResumeRunner() {
  stewardSeen.runningSince ||= Date.now();
  stewardWorksAgain('stopped');
  stewardRunnerRuntime.stopped = false;
  stewardRunnerRuntime.inboxStuck = false;
  stewardRunnerRuntime.retryAt = 0;
  return { ok: true, stopped: false };
}

// 停一个在途管家回合:先 stopSession(既有停止原语 —— 它拿到 activeChildren 里的 abort 句柄直接掐
// 在途 fetch,不依赖 killOnDisconnect 配置),再 abort 我们自己的 signal(双保险;runSessionTurn 的
// 断线语义走的是这条)。线程自己的回合不受影响 —— 这里停的只有管家会话。
// A round that is still being prepared has nothing yet that stopSession could stop: then its owner is told, and the model is not asked at all.
function stewardAbortInflight(inflight) {
  const owner = turnSettlers.get(STEWARD_SESSION_ID);
  try { if (owner?.phase === 'starting') owner.cancel('steward-preempt'); else stopSession(STEWARD_SESSION_ID, 'steward-preempt'); } catch { /* 没有在途子进程即无操作 */ }
  try { if (inflight && inflight.controller) inflight.controller.abort(); } catch { /* 无 AbortController 环境 */ }
}

// ────────────────────────────────────────────────────────────────────────────
// 管家会话(单例)。
// ────────────────────────────────────────────────────────────────────────────

// 引擎解析:stewardProviderId/stewardModel 为空则跟随主端点(§11.1 第 5 项)。
// 返回 { ok:true, route } 或 { ok:false, error:'steward.unsupported_engine', engine }。
function stewardResolveRoute(config) {
  const cfg = (config && typeof config === 'object') ? config : {};
  const explicitId = String(cfg.stewardProviderId || '').trim();
  const unfit = id => ({ ok: false, error: 'steward.unsupported_engine', engine: id,
    message: '当前管家模型无法用于对话，请在设置的「模型分配」中选择可用的对话模型。' });
  if (explicitId) {
    const provider = (cfg.providers || []).find(p => p && p.id === explicitId);
    if (!provider) {
      return { ok: false, error: 'steward.unsupported_engine', engine: explicitId, message: `管家要用的模型服务「${explicitId}」已经不在了,请到设置 › 管家里重新挑一个` };
    }
    if (!stewardChatModelAllowed(provider, cfg.stewardModel)) return unfit(explicitId);
    const route = normalizeSessionEngineRoute({ engine: 'openai', providerId: explicitId, model: String(cfg.stewardModel || '').trim() || provider.model || '' });
    return route ? { ok: true, route } : { ok: false, error: 'steward.unsupported_engine', engine: explicitId, message: `管家要用的模型服务「${explicitId}」不是 OpenAI 兼容的,请到设置 › 管家里换一个` };
  }
  // 跟随主端点。CLI 引擎(Claude / Kimi)在本切片不支持:管家回合的事件流与工具协议要另接一套,
  // 属 116-2。fail-closed 返回稳定信封,而不是悄悄换成别的端点跑起来。
  const route = sessionEngineRouteFromConfig(cfg);
  if (!route || route.engine !== 'openai') {
    const engine = route ? (route.agentCliType || 'claude') : 'none';
    const listed = (cfg.providers || []).some(p => p && (!p.type || String(p.type).startsWith('openai')));
    return { ok: false, error: 'steward.unsupported_engine', engine, message: !listed ? '还没接上能用的模型,管家暂时回不了话。先在向导或设置里接一个模型(本机或云端都行)' : engine === 'none' ? '还没给管家选模型，请到设置 › 管家里挑一个' : `管家要用一个 OpenAI 兼容的模型服务才能回话,现在的主模型走的是命令行引擎(${AGENT_CLI_TYPES[normalizeAgentCliType(engine)].label})。请到设置 › 管家里给它单独挑一个` };   // 走查 #1:不出配置键名
  }
  const model = String(cfg.stewardModel || '').trim();
  const service = (cfg.providers || []).find(p => p?.id === route.providerId);
  if (!stewardChatModelAllowed(service, model || route.model)) return unfit(route.providerId);
  return { ok: true, route: model ? { ...route, model } : route };
}

// 懒创建管家会话。不用 createSession(它生成 sess_* 随机 id;管家要的是固定 id,见 06i 的注释),
// 但字段形状与 createSession 逐条对齐,以便所有既有会话原语(load/save/rewind/压缩)照常可用。
async function ensureStewardSession(config) {
  const resolved = stewardResolveRoute(config);
  if (!resolved.ok) return resolved;
  const existing = await loadSession(STEWARD_SESSION_ID).catch(() => null);
  if (existing && existing.id === STEWARD_SESSION_ID) {
    // 引擎/模型可能在设置里被改过 —— 每次唤醒对齐一次(会话头是路由的权威源,configForSessionEngineRoute
    // 读它)。kind 一旦被外部改坏就纠回来:身份判据全靠它。
    let dirty = false;
    if (existing.kind !== 'steward') { existing.kind = 'steward'; dirty = true; }
    if (!existing.permissionMode) { existing.permissionMode = STEWARD_PERMISSION_MODE; dirty = true; }   // 头坏过、按正文重新拼出来的那条(02 rebuildSessionHead)
    if (JSON.stringify(existing.engineRoute || null) !== JSON.stringify(resolved.route)) { existing.engineRoute = resolved.route; dirty = true; }
    if (dirty) await saveSession(existing).catch(() => {});
    return { ok: true, session: existing, route: resolved.route };
  }
  // 读不到不等于没有:头还在盘上就是这一刻读不了(被占着、磁盘满)。这时建一条新的,会用空的正文盖掉和管家说过的所有话。
  // 头已经收到一边、正文读不懂:重新开始之前把它们原样留一份。
  try {
    await refuseHeldSession(STEWARD_SESSION_ID);
    for (const file of Object.values(sessionBodyPaths(STEWARD_SESSION_ID))) if (await fsp.stat(file).then(stat => stat.size > 0, error => error.code !== 'ENOENT')) await keepDamagedCopy(file);
  } catch (failure) { return { ok: false, error: failure.code, message: failure.message, params: failure.apiParams }; }
  const now = nowIso();
  const session = {
    id: STEWARD_SESSION_ID,
    schemaVersion: SESSION_SCHEMA,
    turnSeq: 0,
    title: STEWARD_SESSION_TITLE,
    summary: '',
    pinned: false,
    // cwd = 数据根:管家没有工作目录的概念(它不动文件),但回合机器要一个存在的目录做 workingDir。
    cwd: paths.data,
    createdAt: now,
    updatedAt: now,
    claudeSessionId: null,
    messages: [],
    providerHistory: [],
    providerHistoryCursor: 0,
    attachments: [],
    engineRoute: resolved.route,
    mission: null,
    missionId: STEWARD_SESSION_ID,
    kind: 'steward',                 // 身份:所有排除面按【这个原始值】判定
    permissionMode: STEWARD_PERMISSION_MODE, // 独立模式,不进 PERMISSION_MODES
  };
  await saveSession(session);
  logEvent({ kind: 'steward_session_created', sessionId: STEWARD_SESSION_ID, providerId: resolved.route.providerId, model: resolved.route.model });
  return { ok: true, session, route: resolved.route };
}
