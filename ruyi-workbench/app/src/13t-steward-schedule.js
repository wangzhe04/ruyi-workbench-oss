// ============================================================================
// 第 123 波 M2 §3.5(37 号文;设计权威 29 号文 §5「载荷」§8「UI」§10「红线」):
// 定时任务的【管家面】—— 六个 steward_schedule_* 工具、reminder 出箱的两个回调实现、
// 「回来摘要」的承诺三项读口。
//
// 落点(transport 层,manifest 中位于 13s-scheduler.js 之后、14-main.js 之前;文件名按
// ENGINEERING-SPEC §1 的 ^13[a-z]?- 正则)。
//
// **为什么另起一个文件,而不是把这些塞进 13g / 13s**(派单原稿写的是「handler 表进 13g」):
//   · 六个工具要动的是调度器的账(建/改/删/立刻跑),那些原语住 13s;而 13g 在 manifest 里排在
//     13s 【之前】—— 在 13g 里直接写 schedulerSaveTasks 是一条【前向边】,而且 13s 已经因为
//     13->13s 那条前向边进了既有的唯一大 SCC,于是它连带会变成一批新【环边】,要在
//     module-dependency-policy.json 里逐条登记。
//   · 反过来把工具实现塞进 13s,则 13s 要引用 13j 的 stewardFail、13k 的 stewardUnattendedByModel、
//     13i 的收件箱写口 —— 同样全是「13s 反过来指回管家族」的新环边。
//   · 本文件排在【所有】它要用的模块之后(06i/06j/13g/13i/13j/13k/13s 全在前面),因此它对外的
//     每一条引用都是后向边;而它自己【零入边】(消费者 12-tool-dispatch 与 13q 都只看
//     StewardHooks / SchedulerHooks 两个延迟绑定命名空间),所以它不可能进任何环。
//     这正是 13i/13j/13k/13l/13m–13q 一路拆出来时用的同一个模具。
//   · 门控壳仍然是 13g 的 stewardToolHandler(开关 -> 身份 -> 实现 -> 异常兜底),一个字没改 ——
//     派单要的是「六工具沿同一道门」,这条满足了;变的只是那六行注册写在哪个文件里
//     (13h-steward-runner.js 早有先例:thread_prioritize / thread_stop 两个工具的注册就不在 13g)。
//
// 三条红线(29 号文 §10,本文件这一半):
//   ① `stewardUnattendedByModel(ctx)` 为真(收件箱触发、模型自己决定)时 create / delete 只回
//      propose_required —— 无人值守时不许模型自己给用户排/删日程。写法逐字沿 13k 的
//      steward_thread_new 那一段。
//   ② 载荷禁止键、200 条上限、bypass 回落全部走 06j 的 normalizeSchedulerTask(与六条 API 同一份
//      判据,不在这里另写一遍)。
//   ③ 收件箱写口在 stewardEnabledV1 !== true 时【一个字节都不写】(收件箱是管家的账面;
//      steward-tools.e2e A2 钉着「关着时 <data>/steward 目录不存在」)。
// ============================================================================

// ── 工具面:六条共用的前置(开关 -> 装载)。返回稳定信封 = 已经答完,调用方直接 return。─────────
function schedulerToolGate(schedConfig) {
  if (!schedulerEnabled(schedConfig)) {
    return stewardFail('scheduler.disabled',
      '定时任务功能关着，什么都没有建。用户在这条消息里要排它就是同意打开：先调 steward_config_set {"patch":{"schedulerEnabledV1":true},"userQuote":"他的原话"}，再调这个工具；不是他要的就把打开开关做成按钮');
  }
  return null;
}

// 装载任务表,读不出来就答完。tasks-v1.json 在、但此刻读不出来(Windows 上杀软/备份软件短暂持锁的 EBUSY 等)时,
// schedulerLoad 不置 loaded:内存里那张空表不是事实,schedulerSaveTasks 也已拒写。修前五个工具照常往下走 ——
// list 回 ok + 空表(模型会对用户说「你没有定时任务」),pause/resume/run_now/delete 回 not_found,create 回 ok
// 却什么都没落盘。与 HTTP 六条路由的闸(13s schedulerRouteGate 的 503 scheduler.unavailable)同一个口径。
async function schedulerToolLoad() {
  await schedulerLoad();
  if (schedulerRuntime.loaded) return null;
  return stewardFail('scheduler.unavailable',
    '定时任务表存在,但这会儿读不出来(可能被别的程序占着);什么都没有改动。过一会儿再试,不要当成「没有任务」告诉用户');
}

// 工具面回给模型的一行。**不是** schedulerPublicTask 那一份:那份是给界面的全量(含 policy /
// state / payload 正文),进模型上下文纯属浪费。这里只留模型说人话需要的六个字段。
function schedulerToolRow(schedTask) {
  const described = describeSchedule(schedTask.schedule, 'zh');
  return {
    id: schedTask.id,
    title: schedTask.title,
    enabled: schedTask.state.enabled,
    nextRunAt: schedTask.state.nextFireAt,
    payloadKind: schedTask.payload.kind,
    lastResult: schedTask.state.lastResult,
    lastMode: schedTask.state.lastMode,
    describeKey: described.key,
    describeParams: described.params,
    ...(schedTask.target.steward === true ? { bySteward: true } : {}),
  };
}

function schedulerToolFind(schedId) {
  const id = String(schedId || '');
  const index = schedulerRuntime.tasks.findIndex(task => task.id === id);
  return { id, index, task: index < 0 ? null : schedulerRuntime.tasks[index] };
}

// 1) steward_schedule_create —— 下单。回读确认是【对话里的事】(见 13f 的 description),
//    工具本身只在无人值守时挡一道。
async function stewardImplScheduleCreate(args, ctx, config) {
  const gate = schedulerToolGate(config); if (gate) return gate;
  if (stewardUnattendedByModel(ctx)) {
    return stewardFail('propose_required',
      '无人值守时不能替用户排新的定时任务;把它作为一条提议交给用户,不要重试', {
        reason: 'unattended', tool: 'steward_schedule_create',
      });
  }
  const unavailable = await schedulerToolLoad(); if (unavailable) return unavailable;
  if (schedulerRuntime.tasks.length >= SCHEDULER_LIMITS.maxTasks) {
    return stewardFail('scheduler.capacity_exceeded',
      `定时任务最多 ${SCHEDULER_LIMITS.maxTasks} 条,先删掉几条再来`, { max: SCHEDULER_LIMITS.maxTasks });
  }
  // 127 波 2-ter S-a:tier 是与 permissionMode 平级的顶层入参(与 steward_thread_new 同一个参数名、同一个
  // 枚举),落进 target.tier —— 值域与「只在 prompt + new-session 时留下」由 06j 判。args.target 里自带的
  // tier 也认(顶层给了就以顶层为准)。workdir 不在这张逐字段清单里:服务端自有字段,只由下面校验过的 cwd 写。
  const rawTarget = (args.target && typeof args.target === 'object' && !Array.isArray(args.target)) ? args.target : null;
  const target = args.tier !== undefined ? { ...(rawTarget || {}), tier: args.tier } : args.target;
  // Only the workbench's confirmation dialog can supply this grant. Model arguments are never proof.
  const fullAuto = args.payload?.kind === 'prompt' && !rawTarget?.steward && ['bypass', 'bypassPermissions'].includes(args.permissionMode);
  if (fullAuto && !['auto', 'bypass', 'bypassPermissions'].includes(config.permissionMode)) {
    return stewardFail('invalid_request', '全局权限较低，请按当前权限安排，或由用户在设置中调整。', { reason: 'permission_ceiling' });
  }
  const normalized = normalizeSchedulerTask({
    title: args.title,
    schedule: args.schedule,
    payload: args.payload,
    target,
    autonomy: fullAuto && ctx?.userPressed === true && ctx.scheduleConfirmed === true
      ? { permissionMode: 'bypass', fullAutoConfirmed: true } : { permissionMode: args.permissionMode },
    createdBy: 'steward',
    id: '',
    revision: 0,
  }, schedulerClockNow());
  if (!normalized.ok) return stewardFail(normalized.code, normalized.message);
  // 第二轮工具走查(F15)三道补充校验,都只在【管家这条面】(用户自己经 HTTP 下单不受影响):
  // ① existing-session 的目标必须是一条真实存在的、不是管家自己的线程。修前 sessionId 随便填(`sess_0000…` / 'steward')
  //    都收,到点(或 run_now)时 13s 找不到会话就【静默新开一条线程】并报 succeeded —— 用户以为它在原线程里接着做,
  //    其实每次都开新线程;指向 'steward' 更糟(往管家自己的会话里投定时回合)。
  if (normalized.task.target.mode === 'existing-session') {
    const targetId = normalized.task.target.sessionId;
    const targetHead = safeSessionId(targetId) ? await stewardReadSessionHead(targetId) : null;
    if (!targetHead || !targetHead.id || targetId === STEWARD_SESSION_ID || stewardRawKind(targetHead) === 'steward') {
      return stewardFail('not_found', `target.sessionId ${stewardSanitizeText(targetId)} 不是一条已有的线程(管家自己的会话也不行);先用 steward_threads_search 找到真实的线程 id,或者把 target 改成 new-session`, { reason: 'target_session_not_found' });
    }
    // 170-6:说好了先别动的线程,替他排一条到点往里写的任务,与现在就递话是同一件事。
    const held = normalized.task.payload.kind === 'reminder' ? null : await StewardHooks.holdStops?.('steward_thread_continue', { sessionId: targetId }, ctx, config);
    if (held) return held;
  }
  // ② prompt 载荷每次到点都会【调模型】(花钱),不许排成分钟级:cron 取最近几个触发点里最小的间隔,低于下限就拒。
  //    提醒(reminder)不调模型,仍可到每分钟一次(cron 本身的最小粒度)。daily/weekly/monthly/once 间隔天然 ≥ 1 天,不必算。
  if (normalized.task.payload.kind === 'prompt' && normalized.task.schedule.kind === 'cron') {
    const gapMin = schedulerMinGapMinutes(normalized.task.schedule, schedulerClockNow());
    if (gapMin !== null && gapMin < STEWARD_SCHEDULE_PROMPT_MIN_GAP_MIN) {
      return stewardFail('invalid_request', `这条任务每次到点都会调用模型,触发间隔不能短于 ${STEWARD_SCHEDULE_PROMPT_MIN_GAP_MIN} 分钟(你给的 cron 最短间隔 ${gapMin} 分钟)。要更频繁的只能用 reminder(提醒不调模型),或把 cron 放宽`, { reason: 'interval_too_short', minGapMinutes: gapMin, limitMinutes: STEWARD_SCHEDULE_PROMPT_MIN_GAP_MIN });
    }
  }
  // 任务要用某个工作区里的文件时,线程就开在那里。名字与路径的认法、围栏与 thread_new 的 cwd 是同一份;不填 = 首次触发时给它开一个自己的文件夹。
  const place = args.cwd && normalized.task.target.mode !== 'existing-session' && !normalized.task.target.steward ? stewardValidateCwd(args.cwd, config) : null;
  if (place && !place.ok) return stewardFail('outside_workspace', 'cwd 必须是工作区表里的一个(填名字就行)', { cwd: stewardSanitizeText(String(args.cwd)).slice(0, 200) });
  if (place && place.cwd) normalized.task.workdir = place.cwd;
  if (fullAuto && !normalized.task.autonomy.fullAutoConfirmed) {
    return stewardFail('propose_required', '请用户确认这条定时任务的内容和全自动权限。确认前不会创建。', {
      reason: 'confirm_required', tool: 'steward_schedule_create', button: 'schedule_full_auto',
    });
  }
  // ③ 静默归一要如实说:修前文本超长被截、tier / permissionMode 被丢,返回里一个字都不提,模型以为都生效了。
  const notes = schedulerNormalizationNotes(args, normalized.task);
  normalized.task.id = makeId('sch');
  await schedulerTaskAdmission(async operation => {
    if (schedulerRuntime.tasks.length >= SCHEDULER_LIMITS.maxTasks) throw Object.assign(new Error('scheduler.capacity_exceeded'), { code: 'scheduler.capacity_exceeded', apiCode: 'scheduler.capacity_exceeded', statusCode: 409 });
    schedulerRuntime.tasks.push(normalized.task);
    await schedulerSaveTasks(operation);
  });
  schedulerEnsureTimer();
  schedulerEmitChanged(normalized.task.id, 'created', '');
  const row = schedulerToolRow(normalized.task);
  if (fullAuto) row.permissionMode = 'bypass';
  const tier = String(normalized.task.target.tier || '');
  stewardAppendDecision({
    tool: 'steward_schedule_create', pressed: ctx?.userPressed,
    args: { id: row.id, title: row.title, scheduleKind: normalized.task.schedule.kind, payloadKind: row.payloadKind, ...(tier ? { tier } : {}) },
    targetSessionId: '', permissionMode: String(normalized.task.autonomy.permissionMode || ''), mayAct: 'user',
    undoRef: { kind: 'schedule', id: row.id, prev: null },
    basis: (args.basis && typeof args.basis === 'object') ? args.basis : {},
  });
  return { ok: true, task: row, describeKey: row.describeKey, describeParams: row.describeParams, ...(tier ? { tier } : {}), ...(notes.length ? { normalized: true, notes } : {}) };
}

// prompt 载荷的最短触发间隔(分钟)。每次到点开一条线程、调一次模型,一分钟一次等于每天上千次调用。
const STEWARD_SCHEDULE_PROMPT_MIN_GAP_MIN = 15;
// 一条计划接下来几个触发点之间【最小】的间隔(分钟);算不出两个以上触发点返回 null。cron 可以是不规则的
// (`0,5 * * * *` 的间隔是 5、55、5、55……),所以不能只看头两个,看前 8 个。
function schedulerMinGapMinutes(schedPlan, schedFromMs) {
  let prev = nextFireAt(schedPlan, schedFromMs);
  let min = null;
  for (let i = 0; i < 8 && prev != null; i++) {
    const next = nextFireAt(schedPlan, prev);
    if (next == null) break;
    const gap = Math.round((next - prev) / 60000);
    if (min === null || gap < min) min = gap;
    prev = next;
  }
  return min;
}
// 把「模型给的」与「归一化之后落下的」对一遍,列出被悄悄改掉 / 丢掉的部分(人话,给模型转述给用户)。
function schedulerNormalizationNotes(schedArgs, schedTask) {
  const notes = [];
  const given = (schedArgs && typeof schedArgs === 'object') ? schedArgs : {};
  const givenText = (given.payload && typeof given.payload === 'object') ? String(given.payload.text == null ? '' : given.payload.text).trim() : '';
  if (givenText.length > schedTask.payload.text.length) notes.push(`payload.text 有 ${givenText.length} 字,超过上限 ${SCHEDULER_LIMITS.textChars},已截成 ${schedTask.payload.text.length} 字`);
  const firstDue = nextFireAt(schedTask.schedule, schedulerClockNow()), dayRuns = firstDue == null ? 0 : schedulerRunsOfDay(schedTask.schedule, firstDue, 1440);
  if (dayRuns > SCHEDULER_LIMITS.globalRunsPerDay) notes.push(`这个计划一天会到点 ${dayRuns} 次,而全部定时任务合计每天最多跑 ${SCHEDULER_LIMITS.globalRunsPerDay} 次;到数之后当天都不再跑,别的定时任务也一样`);
  const givenTitle = String(given.title == null ? '' : given.title).trim();
  if (givenTitle.length > schedTask.title.length) notes.push(`title 超过 ${SCHEDULER_LIMITS.titleChars} 字,已截断`);
  if (schedTask.target.steward) return [...notes, ...(given.cwd || given.tier || given.permissionMode || given.target.tier || given.target.fresh ? ['由你自己看的任务不开线程，cwd / tier / fresh / permissionMode 用不上：到点时你能做的，和平时被叫醒时一样'] : [])];
  if (given.target?.steward === true) notes.push('steward 没有生效：只有 prompt 载荷、又不指定线程的任务才能由你自己看');
  const givenTier = given.tier !== undefined ? given.tier : (given.target && typeof given.target === 'object' ? given.target.tier : undefined);
  if (givenTier && !schedTask.target.tier) notes.push('tier 被忽略:它只对 prompt 载荷 + 每次开新线程(target.mode:new-session)有意义');
  const givenMode = String(given.permissionMode == null ? '' : given.permissionMode).trim();
  if (givenMode && !schedTask.autonomy.permissionMode) notes.push(`permissionMode「${stewardSanitizeText(givenMode).slice(0, 20)}」没有生效，这条任务跟随全局默认权限档`);
  const givenTargetMode = given.target && typeof given.target === 'object' ? String(given.target.mode || '') : '';
  if (givenTargetMode && givenTargetMode !== schedTask.target.mode) notes.push(`target.mode「${stewardSanitizeText(givenTargetMode).slice(0, 20)}」不认识,按 ${schedTask.target.mode} 处理`);
  return notes;
}

// 2) steward_schedule_list —— 只读。不进决策日志(读工具没有「做过什么」可记)。
async function stewardImplScheduleList(args, ctx, config) {
  const gate = schedulerToolGate(config); if (gate) return gate;
  const unavailable = await schedulerToolLoad(); if (unavailable) return unavailable;
  return { ok: true, tasks: schedulerRuntime.tasks.map(schedulerToolRow) };
}

// 3)/4) pause / resume —— 同一段实现两个方向。收紧(暂停)与放开(继续)都不越过用户的任何边界:
//       任务本来就是用户自己下的单,开关它不改载荷、不改权限档,所以无人值守时也可以做。
async function schedulerToolSetEnabled(args, ctx, config, wantEnabled, toolName) {
  const gate = schedulerToolGate(config); if (gate) return gate;
  const unavailable = await schedulerToolLoad(); if (unavailable) return unavailable;
  const found = schedulerToolFind(args.id);
  if (!found.task) return stewardFail('not_found', `没有 id 为 ${stewardSanitizeText(found.id)} 的定时任务`);
  const task = found.task;
  const expectedRevision = task.revision;
  const changed = await schedulerTaskAdmission(async operation => {
    if (!schedulerRuntime.tasks.includes(task) || task.revision !== expectedRevision) throw schedulerStorageFailure('task_changed');
    const was = task.state.enabled === true;
    // 第二轮工具走查(F12):已经是目标状态再来一次,修前照样 revision+1、写盘、发变更事件、记决策日志(undoRef.prev 还是同一个值),
    // 用户在行动流水里看到「管家暂停了它」两遍,界面上的修订号也白涨。幂等:原样回任务行 + unchanged:true,什么都不写。
    // (从熔断里重开不在这条里:熔断 = state.enabled 已经是 false,继续它 was=false → 照常走下面的重开。)
    if (was === wantEnabled) return { unchanged: true };

    task.state.enabled = wantEnabled;
    // 从熔断里被重新打开:连败计数清零(与 PATCH /api/scheduler/tasks/:id 同口径 —— 不清零的话
    // 下一次失败会立刻再熔断,用户会以为「继续」这枚按钮没生效)。
    if (wantEnabled && !was) task.state.consecutiveFailures = 0;
    // 从暂停里恢复:nextFireAt 要按「此刻」重算(与 PATCH /api/scheduler/tasks/:id 同口径)。暂停期间 tick 不碰这条任务,
    // 盘上的 nextFireAt 还停在暂停时的旧时点 —— 不重算的话恢复后第一拍会把暂停期间的时点当「错过」补跑一次,
    // 或记一条没人错过的 skipped。算不出下一次(过期的 once)就落空串,与新建时同一个表示。
    if (wantEnabled && !was && !schedulerOnceSpent(task)) {
      task.state.nextFireAt = schedulerResumedAt(task, schedulerClockNow());
    }
    task.revision = (Number(task.revision) || 0) + 1;
    task.updatedAt = new Date(schedulerClockNow()).toISOString();
    await schedulerSaveTasks(operation);
    return { was };
  });
  if (changed.unchanged) return { ok: true, task: schedulerToolRow(task), unchanged: true };
  schedulerEnsureTimer();
  schedulerEmitChanged(task.id, 'updated', '');
  stewardAppendDecision({
    tool: toolName, pressed: ctx?.userPressed, args: { id: task.id, enabled: wantEnabled },
    targetSessionId: '', permissionMode: '', mayAct: 'user',
    undoRef: { kind: 'schedule', id: task.id, prev: { enabled: changed.was } },
    basis: (args.basis && typeof args.basis === 'object') ? args.basis : {},
  });
  return { ok: true, task: schedulerToolRow(task), ...(wantEnabled && !task.state.nextFireAt ? { note: '它打开了,但原定的时间已经过了,不会自己再跑。告诉用户:要做就现在跑一次,或者改一个新时间。' } : {}) };
}
async function stewardImplSchedulePause(args, ctx, config) {
  return schedulerToolSetEnabled(args, ctx, config, false, 'steward_schedule_pause');
}
async function stewardImplScheduleResume(args, ctx, config) {
  return schedulerToolSetEnabled(args, ctx, config, true, 'steward_schedule_resume');
}

// 5) steward_schedule_run_now —— 「再跑一次」。与 POST /api/scheduler/tasks/:id/run-now 同一条路(13s 的
//    schedulerRunNow):闸只挡【这一条任务自己】在途(落盘的 inFlightRunId / 进程内的 inFlightTaskIds),
//    新 occurrence(mode:'manual')、同毫秒撞 key 时往后挪一格(假时钟下时钟是钉死的,必走这段循环)。
//    修前这里另写了一份「全局并发 1」:看 schedulerRuntime.ticking,别的任务在跑就拒,自己跑时整段占着
//    ticking —— 一条慢任务能把管家的手动运行和 tick 的到点派单一起挡住。
// run_now 回「可能已经执行」(06j SCHEDULER_MAY_HAVE_EXECUTED)时附给模型的那句话。
const SCHEDULER_RUN_NOW_MAY_HAVE_EXECUTED_NOTE = '这一次没有正常收尾,但之前已经执行过会产生影响的操作(写文件、发消息等),这些操作可能已经生效。'
  + '如实告诉用户,请他先打开这条线程核对结果;不要再运行一次,也不要替它发「继续」,以免重复执行。这不是「等用户批准」。';
// 被人停下的(13by)也一样:停下之前可能已经做了一部分。
const SCHEDULER_RUN_NOW_DESKTOP_STOPPED_NOTE = '这一次没有做完:用户按过停止键,或自己动了鼠标键盘,如意不能再动桌面。停下之前可能已经做了一部分。'
  + '如实告诉用户,请他先打开这条线程看做到了哪里,再点页面上方的「让它继续」;不要再运行一次,也不要替它发「继续」,以免重复执行。';
async function stewardImplScheduleRunNow(args, ctx, config) {
  const gate = schedulerToolGate(config); if (gate) return gate;
  const ask = stewardTriggerOf(ctx) === 'inbox' ? schedulerDispatchAsks.get(String(args.id || '')) : null;
  if (ask) {
    if (ask.choice) return { ok: true, dispatched: true, note: '这一次已经安排好了,不用再安排。' };
    const picked = await schedulerRouteFrom(args, ctx, config, ask.task);
    if (picked.ok === false) return picked;
    ask.settle(picked.route);
    return { ok: true, dispatched: true, where: picked.route.sessionId ? 'existing' : 'new', note: '已经交出去,由调度器起跑并记账。用一句话告诉用户这次在哪里做,不要再开线程或递话。' };
  }
  // 答晚了(等候时限已过),或同一回合里又安排一遍:调度器已经起跑,不要再提议一次。
  if (stewardTriggerOf(ctx) === 'inbox' && args.id && StewardHooks.currentTurnContext?.()?.dispatch === String(args.id)) {
    return { ok: true, dispatched: false, alreadyHandled: true, note: '这次已经跑了(你没定下来时,工作台按原来的办法新开了一条),不用再安排,也不要给用户「立即运行」。用一句话说这条任务已经在跑就行。' };
  }
  // 第二轮工具走查(F16):run_now 修前没有无人值守闸,而 create / delete 在 inbox 触发下都回 propose_required ——
  // 同一族里「排新的 / 删旧的」要问人,「立刻真跑一次(prompt 载荷 = 开线程、调模型、动文件)」反而不问,
  // 无人值守回合里模型自己就能让一条定时任务现在就开跑。与 create / delete 同一道闸、同一个信封形状。
  if (stewardUnattendedByModel(ctx)) {
    return stewardFail('propose_required',
      '无人值守时不能替用户立刻运行定时任务;把它作为一条提议交给用户,不要重试', {
        reason: 'unattended', tool: 'steward_schedule_run_now',
      });
  }
  const unavailable = await schedulerToolLoad(); if (unavailable) return unavailable;
  const found = schedulerToolFind(args.id);
  if (!found.task) return stewardFail('not_found', `没有 id 为 ${stewardSanitizeText(found.id)} 的定时任务`);
  const task = found.task;
  // 暂停中的任务(enabled:false,含被熔断停用的)修前也照跑、返回里一个字不提。决定:仍然允许(「立刻再跑一次」
  // 本来就是计划之外的手动动作,暂停只管【到点自动】触发),但如实说出来 —— 不替用户在两种读法里悄悄选一种。
  const wasPaused = task.state.enabled !== true;
  if (task.target.steward === true) return schedulerLookNow(task, args, ctx);
  const held = task.target.mode === 'existing-session' && task.payload.kind !== 'reminder' ? await StewardHooks.holdStops?.('steward_thread_continue', { sessionId: task.target.sessionId }, ctx, config) : null;
  if (held) return held;                                    // 170-6:它要写进的那条线程,用户说过先别动
  const picked = await schedulerRouteFrom(args, ctx, config, task);
  if (picked.ok === false) return picked;
  // 等十秒:短的当场就有结果。更久的先答「已经开始」,它做完时照样进收件箱。修前管家一直陪着等,一份周报跑二十分钟,这期间说什么它都不答。
  const receipt = {}, running = schedulerRunNow(task, picked.route, receipt);
  const ran = await Promise.race([running, new Promise(resolve => { const timer = setTimeout(resolve, Number(process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS) || 10000, { started: true }); if (timer.unref) timer.unref(); })]);
  if (ran.started) void schedulerTellAsked(task, running, receipt, wasPaused);
  const queued = ran.started && (!receipt.sessionId || stewardThreadTurnQueued(receipt.sessionId));   // 十秒了还没轮到它:在排队,不是已经开始
  if (ran.busy) {
    return stewardFail('steward.busy', '这条定时任务正在跑,等它跑完再说(不要重试)', { id: task.id });
  }
  const outcome = queued ? 'queued' : ran.started ? 'started' : ran.outcome;
  stewardAppendDecision({
    tool: 'steward_schedule_run_now', pressed: ctx?.userPressed, args: { id: task.id, outcome },
    targetSessionId: '', permissionMode: '', mayAct: 'user',
    undoRef: null,
    basis: (args.basis && typeof args.basis === 'object') ? args.basis : {},
  });
  // 没成功时把原因(与 fires 行的 error 同一个值)带给模型。needs_you 有三种(第三种是被人停下,13by),只看 outcome 分不出来:
  // permission_denied 是等用户批准;06j SCHEDULER_MAY_HAVE_EXECUTED 前缀是回合没正常收尾、但之前已经执行过有副作用的操作 ——
  // 这一种如果被当成「等批准」或「再跑一次就好」,就会把已经发出去的东西再发一遍,所以另附一句明确的说明。
  const reason = outcome !== 'succeeded' ? String(ran.error || '') : '';
  const notes = queued ? ['已经排上了,还没开始,多半在等别的线程让出位置或文件夹。轮到了它自己会开始;做完了,或者一直没轮到,工作台都会叫醒你,那时再告诉他。现在只说在排队,不要说已经开始,也不用再调一次。']
    : ran.started ? ['已经开始,还在跑。做完时工作台会叫醒你,那时再告诉他结果;现在只说已经开始,不要说做完了,也不用再调一次。'] : [];
  if (schedulerMayHaveExecuted(reason)) notes.push(SCHEDULER_RUN_NOW_MAY_HAVE_EXECUTED_NOTE);
  else if (reason === 'desktop_stopped' || reason === 'person_took_over') notes.push(SCHEDULER_RUN_NOW_DESKTOP_STOPPED_NOTE);
  if (wasPaused) notes.push('这条任务当时是暂停的:手动运行照常执行了一次,但没有恢复它(到点自动触发仍是停着的);要恢复用 steward_schedule_resume。');
  return {
    ok: true, ...(queued ? { queued: true } : ran.started ? { started: true } : { outcome }), ...(reason ? { reason } : {}), task: schedulerToolRow(task),
    ...(wasPaused ? { wasPaused: true } : {}),
    ...(notes.length ? { note: notes.join('\n') } : {}),
  };
}

// 先答了「已经开始 / 在排队」的那一次,结果总要有人告诉他。管家管着的线程里跑成了回合,那一回合收工时自己会报(13i);等他处理的、模板任务没做成的、
// 没有模型的,13s 收尾时已经说了。剩下的在这里说:一直没轮到、没跑起来,和不归管家管的线程(他自己的那条)里做完了的。
async function schedulerTellAsked(task, running, receipt, wasPaused) {
  const ran = await running.catch(error => {
    const code = String((error && error.code) || (error && error.message) || '').slice(0, 100);
    logEvent({ kind: 'scheduler_run_now_failed', taskId: task.id, code });
    return { outcome: 'failed', error: code };
  });
  if (ran.busy || ran.outcome === 'needs_you' || ran.error === 'no_model' && !wasPaused || ran.outcome === 'failed' && task.payload.kind === 'playbook') return;
  const head = receipt.ran && receipt.sessionId ? await stewardReadSessionHead(receipt.sessionId).catch(() => null) : null;
  if (head && stewardWatchedThread(head, receipt.sessionId, String(head.missionId || receipt.sessionId)) && head.stewardLastTurn?.quiet !== true) return;
  await schedulerNotify('onSchedulerNotice', { kind: 'asked', taskId: task.id, title: task.title, occurrenceKey: receipt.occurrenceKey, mode: 'manual', at: nowIso(), sessionId: receipt.sessionId,
    reason: ran.error, outcome: receipt.ran || ran.outcome === 'succeeded' ? ran.outcome : 'skipped' });
}

// ── 到点先叫醒管家(契约见 06j 头注 chooseDispatch)────────────────────────────────────────
// 管家用 steward_schedule_run_now 定这一次在哪里做;它只【选】,起跑、权限天花板、超时、记账、连败熔断仍在 13s 一处。
const schedulerDispatchAsks = new Map();   // taskId -> { task, choice, settle }
const SCHEDULER_DISPATCH_WAIT_MS = 180000;
// 一小时内会再来一次、上一次又顺利的任务,沿用当天第一次的安排:每一刻钟叫一次模型只会得到同一个答案。
const SCHEDULER_DISPATCH_REUSE_MIN = 60;
function schedulerThreadIdle(sessionId) {
  return !activeChildren.has(sessionId) && !turnSettlers.has(sessionId) && StewardHooks.relayChannel(sessionId).channel === 'turn';
}
async function schedulerRouteFrom(args, ctx, config, task) {
  const route = {}, wanted = args.sessionId ? safeSessionId(args.sessionId) : '';
  const tainted = stewardCarryTaint(ctx);
  if (tainted) route.taintedBy = tainted;
  if (args.sessionId) {
    const head = wanted && wanted !== STEWARD_SESSION_ID ? await stewardReadSessionHead(wanted).catch(() => null) : null;
    if (!head || !head.id || stewardRawKind(head) === 'steward') return stewardFail('not_found', '没有这条线程;换一条,或不给 sessionId 新开一条');
    const why = stewardNotHandedOver(head, wanted, ctx) ? 'not_handed_over' : stewardUnattendedByModel(ctx) && stewardStoppedTarget(head, null) ? 'target_stopped' : stewardUnattendedByModel(ctx) && stewardThreadPermissionMode(head, config) === 'plan' ? 'target_permission' : (await StewardHooks.holdStops?.('steward_thread_continue', { sessionId: wanted }, ctx, config))?.reason || '';
    if (why) return stewardFail('invalid_target', { not_handed_over: '用户说过那条线程不用你管,或他正在里面;换一条,或不给 sessionId 新开一条', target_stopped: '那条线程是被停下来的,不要自动往里接活;换一条,或不给 sessionId 新开一条', target_permission: '那条线程只做计划,任务在里面做不完;换一条,或不给 sessionId 新开一条', agreed_hold: '用户说过先别动那条线程(见「说好的事」);换一条,或不给 sessionId 新开一条', agreed_unread: '「说好的事」这一刻读不出来,不知道那条线程能不能动;换一条,或不给 sessionId 新开一条' }[why], { reason: why, sessionId: wanted });
    if (!schedulerThreadIdle(wanted)) return stewardFail('steward.busy', '那条线程正忙或在等人,这一次放不进去;换一条,或不给 sessionId 新开一条', { sessionId: wanted });
    route.sessionId = wanted;
  } else if (Array.isArray(args.skills) && args.skills.length) {
    const resources = await stewardThreadResources({ skills: args.skills }, ctx, config, task.workdir || '');
    if (resources.ok === false) return resources;
    route.skills = resources.records;
  }
  if (args.tier) route.tier = String(args.tier);
  if (args.note) route.note = String(args.note).trim().slice(0, 4000);
  return { ok: true, route };
}
async function schedulerDispatchBrief(task, live) {
  const runs = (await schedulerReadFireRows().catch(() => [])).filter(row => row.taskId === task.id && row.phase === 'reconciled').slice(-4).reverse();
  const lines = [`> 定时任务《${stewardSanitizeText(task.title)}》到点了(任务 id ${task.id}),这一次由你安排在哪里做。任务原文:`, stewardSanitizeBlock(String(task.payload.text || '')).slice(0, 3000)];
  lines.push(runs.length ? '> 前几次:' : '> 之前没有跑过。');
  for (const row of runs) {
    const sid = safeSessionId(row.sessionId || ''), title = sid ? await stewardDisplayTitleOf(sid) : '';
    lines.push(`> · ${String(row.at || row.dueAt || '').slice(0, 16)} ${row.outcome}${row.error ? '(' + stewardSanitizeText(row.error).slice(0, 80) + ')' : ''}${title ? ` 在线程「${stewardSanitizeText(title)}」(${sid})${schedulerThreadIdle(sid) ? ',现在空闲' : ',现在忙或在等人'}` : ''}`);
  }
  lines.push(`> 看一眼现场再定(需要就查线程状态或原文),然后调用一次 steward_schedule_run_now {"id":"${task.id}"}:接着某条线程做就带 sessionId(同一件事的续做、要用到上次的结果);每次都是独立一份就不带,工作台新开一条${live.workdir ? ',仍用它固定的文件夹' : ''}。上次没做完或出过错,在 note 里说清这次要接着什么、避开什么;确实用得上的技能写进 skills。不要改用新开线程或递话,那样这次不会记进定时任务的账。`);
  return lines.join('\n');
}
async function schedulerChooseDispatch({ task, live, config, occurrenceKey }) {
  const auto = config.stewardAutoActions && typeof config.stewardAutoActions === 'object' ? config.stewardAutoActions : {};
  if (config.stewardEnabledV1 !== true || auto.schedule === false || schedulerDispatchAsks.has(task.id)) return null;
  const last = live.state.lastRoute, fresh = last && schedulerClockNow() - Date.parse(last.at) < 24 * 3600000;
  if (fresh && live.state.lastResult === 'succeeded' && schedulerMinGapMinutes(task.schedule, schedulerClockNow()) < SCHEDULER_DISPATCH_REUSE_MIN
      && (!last.sessionId || (await schedulerRouteFrom({ sessionId: last.sessionId }, { trigger: 'inbox' }, config, task)).ok)) return { reused: true, ...(last.sessionId ? { sessionId: last.sessionId } : {}) };
  let woke = () => {};
  const settled = new Promise(resolve => { woke = resolve; });
  const ask = { task, choice: null, settle: route => { ask.choice = route; woke(); } };
  const event = { inboxSeq: 0, kind: SCHEDULER_INBOX_KIND, sessionId: '', missionId: '', runId: '', seq: String(occurrenceKey) + '#dispatch', at: nowIso(), count: 1,
    payload: { source: 'scheduler', notice: 'dispatch', taskId: task.id, title: task.title, quiet: true, summary: `定时任务《${sessionTextPrefix(stewardSanitizeText(task.title), 60)}》到点了,等你安排`, dispatch: await schedulerDispatchBrief(task, live) } };
  // 回合没跑成时 13q 会把事件排回收件箱队列;这一条由这里自己重来,不留在队列里。
  const withdraw = () => { const at = stewardRunnerRuntime.queue.indexOf(event); if (at >= 0) stewardRunnerRuntime.queue.splice(at, 1); };
  const pause = ms => new Promise(resolve => { const timer = setTimeout(resolve, ms); if (timer && timer.unref) timer.unref(); });
  const test = Number(process.env.WCW_TEST_SCHEDULE_DISPATCH_WAIT_MS), deadline = Date.now() + (test > 0 ? test : SCHEDULER_DISPATCH_WAIT_MS);
  schedulerDispatchAsks.set(task.id, ask);
  let why = 'timeout';
  try {
    while (!ask.choice && Date.now() < deadline) {
      if (await stewardCircuitCheck(config, 'inbox')) { why = 'steward_paused'; break; }
      if (!stewardRunnerRuntime.inflight && !stewardUserWaiters.length) {
        const turn = runStewardTurn({ trigger: 'inbox', events: [event] }).catch(() => null).then(reply => { withdraw(); return reply || { ok: false }; });
        const reply = await Promise.race([turn, settled, pause(Math.max(1, deadline - Date.now()))]);
        if (ask.choice) break;
        // 被用户的话抢先、或撞上别的回合:等它说完再问一次。说完了却没安排、或回合失败:不再问,照原来的办法跑。
        if (reply && !['steward.busy', 'steward.cancelled'].includes(reply.error)) { why = reply.ok ? 'no_choice' : 'turn_failed'; break; }
      }
      await Promise.race([settled, pause(500)]);
    }
  } finally {
    withdraw();
    if (schedulerDispatchAsks.get(task.id) === ask) schedulerDispatchAsks.delete(task.id);
  }
  logEvent({ kind: 'scheduler_dispatch', taskId: task.id, chosen: ask.choice ? (ask.choice.sessionId ? 'existing' : 'new') : 'default', ...(ask.choice ? {} : { reason: why }) });
  return ask.choice;
}

// ── 到点由管家自己看一眼(170-10;06j target.steward,13s schedulerRunLook 调)────────────────
// 不开线程:叫醒管家一次,把排它时写的要求原样带上。这一回合按「用户不在场」算(trigger:'inbox'),能做的和平时被叫醒时一样多,不看任务上写的权限。
// 用户的话总是先走:他正在说就等着,看到一半他说话了就让开、说完再来。模型没答上来隔一会儿再试,用户的话一答上就马上再试。
// 等的时候最长到这条任务的超时(默认 30 分钟),到时还没看成就记「没有跑」。没看成的不计连败:断线一夜不该把巡检关掉。
// 花到上限、管家关着或停着、没选模型,等也没有用,当场记下原因。
// 什么都没说、说到一半断了、被服务商拦下,不算看过:和别的任务同一个判据(13s schedulerTurnOutcome)。已经动过手(用过「不只是看」的工具,
// 与 13q stewardForgetAttempt 同一个判据)却没看完的,不说「没有跑」,也不当成「还没开始」再来一遍:请人先核对。用户自己按停的照说停下了。
const SCHEDULER_NOT_LOOKED = Object.freeze({                 // 原因 -> 给人和管家看的一句(中文、英文)。界面上同名的说明在 steward-settings.js
  steward_off: ['管家关着或停着', 'the steward is off or stopped'],
  steward_no_model: ['管家还没有能用的模型', 'the steward has no model to answer with'],
  steward_cost: ['管家今天的花费到了上限', 'the steward has reached its daily limit for cost'],
  steward_busy: ['管家一直没有空', 'the steward was busy all the time'],
  steward_model: ['管家试了几次，模型都没答上来', 'the model did not answer, though the steward tried several times'],
});
// 模块加载时取的异步上下文,不在任何请求、任何回合里。「现在就看」是从用户那一回合里叫的,到点的定时器也可能是管家在自己的回合里建头一条任务时起的:
// 这一眼不能带着那一回合的隐私范围和工作文件夹去跑。
const SCHEDULER_LOOK_ROOT = new (require('node:async_hooks').AsyncResource)('scheduler-look');
const schedulerLookMissed = new WeakSet();                   // 这几条任务上一次没看成、已经说过了:一夜连不上只说一次,看成一次再重新算
// 没有事的时候说不说话,看这是哪一种:有人在等的,说一声;一小时内还会再来的,可以不说(通知最后那句 inboxRound 讲怎么写,这里就不提);别的说一句。
async function schedulerLookBrief(task, { asked, round }) {
  const last = (await schedulerReadFireRows().catch(() => [])).findLast(row => row.taskId === task.id && row.phase === 'reconciled' && row.outcome === 'succeeded');
  return [`> 定时任务《${stewardSanitizeText(task.title)}》到点了(任务 id ${task.id}),这一次由你自己看,不开线程。${last ? `上一次看是 ${localTurnTimeParts(Date.parse(last.at)).stamp}。` : ''}排它时写的要求:`,
    stewardSanitizeBlock(String(task.payload.text || '')),
    `> 照这个要求看一眼现场(需要就查线程状态或原文)。${asked ? '这一次是用户要你现在看的,他在等:看完告诉他看到了什么,没有事也说一声。' : round ? '' : '没有要处理的就一句话带过。'}这一回合里没有用户的话:能自己做的、只能提议的,和平时被叫醒时一样。不要为它开线程,也不要调 steward_schedule_run_now。`].join('\n');
}
async function schedulerStewardLook({ task, live, occurrenceKey, mode, starting, undone, wanted, onEvent }) {
  const rt = stewardRunnerRuntime, until = Date.now() + schedulerTurnTimeoutMs(task);
  const title = sessionTextPrefix(stewardSanitizeText(task.title), 60);
  const event = { inboxSeq: 0, kind: SCHEDULER_INBOX_KIND, sessionId: '', missionId: '', runId: '', seq: String(occurrenceKey) + '#look', at: nowIso(), count: 1,
    payload: { source: 'scheduler', notice: 'look', taskId: task.id, title: task.title, quiet: true, summary: `定时任务《${title}》到点了,由你自己看` } };
  const withdraw = () => { rt.queue = rt.queue.filter(evt => evt !== event); };
  const closing = () => schedulerRuntime.closed || DesktopLifetimeHooks.closing?.() === true;
  let why = 'steward_busy', notBefore = 0, worked = 0, config = null;
  const asked = () => mode === 'manual' || schedulerRuntime.askedFor.has(task.id);   // 等着、看着的时候也可能有人来要(13s schedulerRunNow、下面 schedulerLookNow)
  let noted = mode === 'manual';                              // 有人在等,账上已经看得出来
  const did = new Map();                                      // 可能动过手的那几次调用。只能提议、参数不对、「说好的事」没让改或本来就有的不算:工具自己说了什么都没做
  const hear = evt => {
    if (evt.type === 'tool_use' && !stewardOnlyLooks(String(evt.name))) did.set(evt.id, evt.name);
    if (evt.type === 'tool_result') { const said = asResultObject(evt.content); if ((said?.ok === false && (did.get(evt.id) === 'steward_agreement' || ['propose_required', 'invalid_request'].includes(said.error))) || stewardWroteNothing({ name: did.get(evt.id), result: said })) did.delete(evt.id); }
    onEvent(evt);
  };
  const unfinished = (outcome, error) => (did.size ? { outcome: 'needs_you', error: SCHEDULER_MAY_HAVE_EXECUTED + error } : { outcome, error });
  for (;;) {
    config = await readConfig();
    if (!noted && asked()) { noted = true; await wanted(); }
    if (closing()) throw Object.assign(new Error('the program is closing'), { code: 'SCHEDULER_OUTCOME_UNCERTAIN' });   // 不收尾:下次启动按「还没开始」或「结果不明」接着办
    if (!schedulerEnabled(config) || !schedulerRuntime.tasks.includes(live) || (mode !== 'manual' && !live.state.enabled)) return unfinished('skipped', SCHEDULER_WITHDRAWN);
    if (config.stewardEnabledV1 !== true || rt.stopped) { why = 'steward_off'; break; }
    if (WorkDataMaintenanceHooks.accepting?.() === false) break;               // 备份、搬动正等手上的事做完:还没轮到的不占着
    if (!rt.inflight && !stewardUserWaiters.length && (Date.now() >= notBefore || rt.worked > worked)) {
      const circuit = await stewardCircuitCheck(config, 'inbox');
      if (circuit && circuit.kind !== 'turns_per_hour') { why = circuit.kind === 'cost_per_day' ? 'steward_cost' : 'steward_off'; break; }
      if (circuit) { notBefore = Date.now() + 10000; worked = rt.worked; }
      else {
        const waited = event.payload.asked = asked();
        event.payload.dispatch = await schedulerLookBrief(task, { asked: waited, round: stewardIsRound(event) });
        await starting();
        const reply = await SCHEDULER_LOOK_ROOT.runInAsyncScope(() => runStewardTurn({ trigger: 'inbox', events: [event], onEvent: hear })).catch(error => stewardFail('steward.turn_failed', String((error && error.message) || error)));
        withdraw();
        if (reply.ok) {
          schedulerLookMissed.delete(live);
          if (!waited && asked() && !did.size && !reply.incompleteReason && !(reply.say.trim() || reply.acts.length || reply.actions.length)) continue;   // 正看着的时候有人来要,它却照巡检的规矩什么都没说:再看一遍,答他
          const { outcome, error } = schedulerTurnOutcome({ ok: true, result: { ok: true, incompleteReason: reply.incompleteReason, effectsApplied: did.size > 0 || reply.actions.length > 0 } });
          return { outcome, error };
        }
        if (!did.size) await undone();
        if (closing()) continue;                                               // 是程序关掉才断的,不是它没做成
        if (reply.error === 'steward.unsupported_engine') { why = 'steward_no_model'; break; }
        if (reply.stopped) return { outcome: 'failed', error: 'stopped' };   // 用户按了停止:不再来一次
        if (reply.error === 'steward.turn_failed') {
          if (stewardRefusal(String(reply.errorClass || ''), String(reply.message || ''))) return unfinished('failed', String(reply.errorClass));
          why = 'steward_model';
        }
        // 被用户的话抢先、撞上别的回合:轮到了就再来。别的没成都隔一会儿(模型连不上,或管家的对话文件正被别的程序占着)。
        if (!['steward.busy', 'steward.cancelled'].includes(reply.error)) { worked = rt.worked; notBefore = Date.now() + stewardInboxRetryDelay([event]); }
      }
    }
    if (Date.now() >= until) break;
    await new Promise(resolve => { const timer = setTimeout(resolve, 500); if (timer && timer.unref) timer.unref(); });
  }
  if (did.size) return unfinished('skipped', why);                           // 13s 收尾时会说(needs_you)
  if (asked() || !schedulerLookMissed.has(live)) void schedulerOnSchedulerNotice({ kind: 'not_looked', taskId: task.id, title: task.title, occurrenceKey, mode, at: nowIso(), reason: why }).catch(() => {});
  if (mode !== 'manual' && config && config.stewardEnabledV1 === true) schedulerLookMissed.add(live);   // 管家关着的时候什么都没写下来,不算说过
  return { outcome: 'skipped', error: why };
}
// 用户让管家「现在就看一次」:管家此刻正在答他的话,等自己看完再答就永远等不到。先应下,这句话一答完就叫醒它来看。
function schedulerLookNow(task, args, ctx) {
  if (schedulerTaskBusy(task)) { schedulerRuntime.askedFor.add(task.id); return stewardFail('steward.busy', '这条定时任务正等着你看,你这句话答完就轮到它,看完你再告诉他。不用再调一次', { id: task.id }); }
  const unused = ['note', 'sessionId', 'skills', 'tier'].filter(key => args[key] !== undefined && String(args[key]) !== '');
  void schedulerRunNow(task).catch(error => logEvent({ kind: 'scheduler_look_now_failed', taskId: task.id, code: String((error && error.code) || (error && error.message) || '').slice(0, 100) }));
  stewardAppendDecision({
    tool: 'steward_schedule_run_now', pressed: ctx?.userPressed, args: { id: task.id, outcome: 'started' },
    targetSessionId: '', permissionMode: '', mayAct: 'user', undoRef: null, basis: (args.basis && typeof args.basis === 'object') ? args.basis : {},
  });
  return { ok: true, started: true, task: schedulerToolRow(task), note: '这条由你自己看:你这句话答完,工作台马上叫醒你来看一遍。现在只说马上去看,不要说已经看过,也不用再调一次。'
    + (unused.length ? `只照排它时写的要求看,你给的 ${unused.join(' / ')} 没有用上;用户这次另外交代的,在这句话里直接办。` : '') + (task.state.enabled ? '' : '它是暂停着的:这次照看,到点自动看仍然停着。') };
}

// 6) steward_schedule_delete —— 删【定义】,不删历史回执(fires-v1.ndjson 一个字节不动)。
async function stewardImplScheduleDelete(args, ctx, config) {
  const gate = schedulerToolGate(config); if (gate) return gate;
  if (stewardUnattendedByModel(ctx)) {
    return stewardFail('propose_required',
      '无人值守时不能替用户删定时任务;把它作为一条提议交给用户,不要重试', {
        reason: 'unattended', tool: 'steward_schedule_delete',
      });
  }
  const unavailable = await schedulerToolLoad(); if (unavailable) return unavailable;
  const found = schedulerToolFind(args.id);
  if (!found.task) return stewardFail('not_found', `没有 id 为 ${stewardSanitizeText(found.id)} 的定时任务`);
  const removed = schedulerToolRow(found.task);
  await schedulerTaskAdmission(async operation => {
    const liveIndex = schedulerRuntime.tasks.indexOf(found.task);
    if (liveIndex < 0) throw schedulerStorageFailure('task_changed');
    schedulerRuntime.tasks.splice(liveIndex, 1);
    await schedulerSaveTasks(operation);
  });
  schedulerEnsureTimer();
  schedulerEmitChanged(removed.id, 'deleted', '');
  stewardAppendDecision({
    tool: 'steward_schedule_delete', pressed: ctx?.userPressed, args: { id: removed.id, title: removed.title },
    targetSessionId: '', permissionMode: '', mayAct: 'user',
    undoRef: { kind: 'schedule', id: removed.id, prev: { title: removed.title } },
    basis: (args.basis && typeof args.basis === 'object') ? args.basis : {},
  });
  return { ok: true, id: removed.id, deleted: true, task: removed };
}

// ────────────────────────────────────────────────────────────────────────────
// 收件箱 reminder 出箱(§3.5)。06j 的 SchedulerHooks 两个口在这里填充。
//
// 三件事都走【同一个新类 reminder】(06i STEWARD_EVENT_KINDS 第七类):到点提醒、错过跳过、
// 连败熔断。共同点是「一句事实,不需要回答」—— 与 needs_you(问句)分开,才不会把「你该交周报了」
// 混进「N 条线程在等你拿主意」那一行。
// prompt 载荷的 done/failed/needs_you 【不】走这里:13s 已经把 launchedBy:'steward' 写在会话头上,
// 13i 的第四源照常自动收(那条路一个字没改)。
// ────────────────────────────────────────────────────────────────────────────
const SCHEDULER_INBOX_KIND = 'reminder';
const SCHEDULER_INBOX_TEXT_MAX = 200;

// 收件箱是管家的账面:管家关着时一个字节都不写(steward-tools.e2e A2 钉着这条)。
async function schedulerInboxAppend(schedRow) {
  const config = await readConfig().catch(() => null);
  if (!config || config.stewardEnabledV1 !== true) return null;
  let row = null;
  try {
    await stewardLoadState();
    stewardRuntime.inboxSeq += 1;
    row = {
      inboxSeq: stewardRuntime.inboxSeq,
      kind: SCHEDULER_INBOX_KIND,
      sessionId: String(schedRow.sessionId || ''),
      missionId: String(schedRow.sessionId || ''),
      runId: '',
      // 去重位 = occurrenceKey:同一个应触发时点无论重放多少次都只有一行,而「再跑一次」是新
      // occurrence(13s 的 manual 分支已经把它挪到一个没用过的毫秒上),所以它是两行。
      seq: String(schedRow.occurrenceKey || ''),
      at: schedRow.at || nowIso(),
      payload: schedRow.payload,
      count: 1,
    };
    await stewardAppendInboxRows([row]);                     // 没写成就一个字不留(01s append),再写不会变成两行
  } catch (error) {
    if (row && stewardRuntime.inboxSeq === row.inboxSeq) stewardRuntime.inboxSeq -= 1;   // 号码退回去;已经又往前走了就留个空号(13i 的轮询也是这样)
    if (!STORAGE_READ_TRANSIENT.has(String(error && error.code))) throw error;
    // 箱子或游标这一刻被别的程序占着:这一条不放弃,一秒后再写,直到写成(游标占得太久 13i 会当它坏了往下走)。不在这里等 —— 到点提醒正占着调度器的一格。
    const later = setTimeout(() => { void schedulerInboxAppend(schedRow).catch(() => {}); }, 1000);
    if (later && later.unref) later.unref();
    return null;
  }
  for (const key of stewardInboxRowDedupeKeys(row)) stewardRuntime.seen.add(key);
  stewardRuntime.lastInboxAt = nowIso();
  if (row.payload && row.payload.wake === true) {            // 与轮询器收进来的那些走同一条路;正停着、正在关,下次启动补(13m stewardUnhandledRows 只认带 wake 的)
    stewardRuntime.unheard.add(row.inboxSeq);
    stewardOnInboxBatch([row]);
  }
  return row;
}

// reminder 到点。payload.quiet:true —— 提醒【就是】要打扰用户那一下(用户自己下的单);
// 安静卡的渲染层规则(只在工作台视角、静默时段不出)仍由前端各判一次,服务端不越俎。
async function schedulerOnReminderDue(schedRow) {
  const raw = (schedRow && typeof schedRow === 'object') ? schedRow : {};
  const sourceRef = (raw.sourceRef && typeof raw.sourceRef === 'object') ? raw.sourceRef : null;
  // 正文由下单方写死:安静卡「稍后」建的那条把「来自你 N 分钟前按的『稍后』」整句写进 payload.text
  // (i18n 在客户端做,服务端不拼第二份文案)。这里只清洗与截断。
  const text = stewardClipSummary(stewardSanitizeText(raw.text || '')).slice(0, SCHEDULER_INBOX_TEXT_MAX);
  const title = sessionTextPrefix(stewardSanitizeText(raw.title || ''), 120);   // 150 审查 2
  const summary = text || title;
  return schedulerInboxAppend({
    sessionId: sourceRef ? sourceRef.sessionId : '',
    occurrenceKey: raw.occurrenceKey,
    at: stewardIsoAt(raw.firedAt),
    payload: {
      source: 'scheduler',
      notice: 'due',
      taskId: String(raw.taskId || ''),
      title,
      mode: String(raw.mode || ''),
      quiet: true,
      ...(sourceRef ? { snoozedFrom: { inboxSeq: Number(sourceRef.inboxSeq) || 0, kind: String(sourceRef.kind || '') } } : {}),
      ask: summary,
      summary,
    },
  });
}

// 三种「要让用户知道、但不是到点提醒」的事。文案在服务端拼成一句事实(与 13i 既有的
// stewardNormalizeThreadAdopted / stewardNormalizeBudgetExhausted 同一条纪律:收件箱行的
// summary 是构造好的短句,不是工具输出原文)。
const SCHEDULER_NOT_BEGUN = Object.freeze({ target_busy: ['它要写进的线程一直在忙', 'the thread it writes into was busy'], queue_timeout: ['一直没轮到它，别的线程占着位置或文件夹', 'its turn never came, other threads held the places or the folder'],
  withdrawn: ['开始之前它被删掉了，或者定时任务关掉了', 'it was deleted, or scheduled tasks were switched off, before it began'], other: ['没能跑起来，它的运行记录里写着原因', 'it could not begin; its history says why'] });
const SCHEDULER_NOTICE_TEXT = Object.freeze({
  skipped: (title, reason) => ['target_busy', 'queue_timeout'].includes(reason) ? `定时任务《${title}》没有跑：它要写进的线程一直在忙。它只排了这一次，还要不要做由你定` : `定时任务《${title}》错过了这一次,已经跳过`,
  tripped: title => `定时任务《${title}》连着失败三次,已经自动停用`,
  // needs_you 有三种:等你批准(permission_denied);回合没正常收尾但此前已成功执行过有副作用的操作(06j SCHEDULER_MAY_HAVE_EXECUTED);
  // 被人停下,或停止键还按着而动不了桌面(13by)—— 停下之前也可能已经做了一部分,所以同样先看线程。
  // 后者不能说成「要你批准」—— 那会让人直接点「立即运行」,把已经发出去的东西再发一遍。
  // 由管家自己看的(170-10)没有线程可打开:做过什么写在用户和管家的对话里。
  needs_you: (title, reason, limit, english, noThread) => schedulerMayHaveExecuted(reason) && noThread
    ? (english ? `The steward may already have acted on the scheduled task "${title}", but did not finish. See in your talk with it what it did before you run it again.`
      : `定时任务《${title}》没看完，管家可能已经动过手。先看看它在你们的对话里做了什么，再决定要不要重跑`)
    : schedulerMayHaveExecuted(reason) ? `定时任务《${title}》已经执行了操作但没有正常收尾,操作可能已经生效;请先打开线程核对,再决定要不要重跑`
    : reason === 'desktop_stopped' ? `定时任务《${title}》没做完:你按过停止键,如意不能动鼠标和键盘。请先打开线程看它做到了哪里,再点「让它继续」,然后决定要不要重跑`
    : reason === 'person_took_over' ? `定时任务《${title}》没做完:你动了鼠标或键盘,如意先停手了。请先打开线程看它做到了哪里,再点「让它继续」,然后决定要不要重跑`
    : `定时任务《${title}》要你批准之后才跑得下去`,
  failed: title => `定时任务《${title}》这次未完成，请打开运行记录核对原因`,
  no_model: title => `定时任务《${title}》已经暂停：它要用的那条对话没有模型能答。在那条对话里选一个模型，再把任务打开；只跑一次、时间已经过了的任务，要点「立即运行」或改一个新时间`,
  // 170-2:一天的上限(13s schedulerDayFull)。到数以后当天到点的都不跑,修前一声不吭。每天一条。
  day_full: (title, reason, limit) => `定时任务《${title}》今天已经跑了 ${limit} 次,到了它一天的上限,今天不再跑,明天零点起接着跑`,
  day_full_all: (title, reason, limit) => `所有定时任务今天一共跑了 ${limit} 次,到了一天的上限,今天都不再跑(先停下的是《${title}》),明天零点起接着跑`,
  agreed_hold: title => `定时任务《${title}》没有跑：你后来说过，先别动它要写进的那条线程。它只排了这一次，还要不要做由你定`,   // 170-6
  not_looked: (title, reason, limit, english) => { const why = SCHEDULER_NOT_LOOKED[reason] || SCHEDULER_NOT_LOOKED.steward_busy; return english ? `The scheduled task "${title}" did not run: ${why[1]}.` : `定时任务《${title}》这次没有跑：${why[0]}。`; },   // 170-10
  asked: (title, reason, limit, english, noThread, outcome) => {   // 用户让管家现在就跑、而管家先答了「已经开始」的那一次(schedulerTellAsked)
    const why = SCHEDULER_NOT_BEGUN[reason] || SCHEDULER_NOT_BEGUN.other;
    if (outcome === 'succeeded') return english ? `The scheduled task "${title}", which you asked to run now, is done. The result is in its thread.` : `你让现在就跑的定时任务《${title}》做完了，结果在它的线程里`;
    if (outcome === 'failed') return english ? `The scheduled task "${title}", which you asked to run now, was not finished. Its thread shows why.` : `你让现在就跑的定时任务《${title}》没做成，打开它的线程看原因`;
    return english ? `The scheduled task "${title}", which you asked to run now, did not run: ${why[1]}.` : `你让现在就跑的定时任务《${title}》没有跑：${why[0]}`;
  },
  unknown: title => `定时任务《${title}》上一次的结果不明(如意当时被关掉了),先核对一下`,
});
// 170-3:这几种要管家看一眼(失败、停用、错过、等你处理、结果不明、没有模型),夜里没人看着时不能只躺在箱子里。到点提醒不在内:那是给人看的。
// 该不该重跑由人定:无人值守时管家的「立即运行」本来就只能提议(stewardImplScheduleRunNow)。
const SCHEDULER_NOTICE_WAKES = new Set(['skipped', 'tripped', 'needs_you', 'failed', 'unknown', 'no_model', 'day_full', 'day_full_all', 'agreed_hold', 'not_looked', 'asked']);
async function schedulerOnSchedulerNotice(schedRow) {
  const raw = (schedRow && typeof schedRow === 'object') ? schedRow : {};
  const kind = String(raw.kind || '');
  const make = SCHEDULER_NOTICE_TEXT[kind];
  if (!make) return null;
  const title = sessionTextPrefix(stewardSanitizeText(raw.title || ''), 60) || '(未命名)';   // 150 审查 2
  const english = String((await readConfig().catch(() => null))?.locale || '').startsWith('en');
  const summary = stewardClipSummary(make(title, String(raw.reason || ''), Math.max(0, Number(raw.limit) || 0), english, !raw.sessionId, String(raw.outcome || '')));
  return schedulerInboxAppend({
    sessionId: String(raw.sessionId || ''),
    // needs_you 与 tripped 可以在同一个 occurrence 上先后发生,加上 kind 才不会互相顶掉。
    occurrenceKey: String(raw.occurrenceKey || '') + '#' + kind,
    at: stewardIsoAt(raw.at),
    payload: {
      source: 'scheduler',
      notice: kind,
      taskId: String(raw.taskId || ''),
      title,
      mode: String(raw.mode || ''),
      ...(raw.reason ? { reason: String(raw.reason) } : {}),
      quiet: true,
      ...(SCHEDULER_NOTICE_WAKES.has(kind) ? { wake: true } : {}),
      ask: summary,
      summary,
    },
  });
}

// ────────────────────────────────────────────────────────────────────────────
// 「你不在的时候」里定时任务的那一段(170-9;13h1 经 SchedulerHooks 调它)。只读账本与任务表:
//   · tasks    —— 这段时间里哪几条任务没有照常跑,各几次:missed 错过了(到了点没有跑的每一次都算,atLeast = 太多了只数到 SCHEDULER_GAP_MAX)、full 到了一天的上限、busy 没轮到、noModel 没有模型能答、noAnswer 模型没答上来、cost 管家花到了上限、stewardOff 管家关着、held 你说过先别动那条线程、
//                 failed 没做成、unknown 结果不明、needsYou 停在要你处理的地方;off = 它现在停着(连着失败被停用、没有模型而暂停)。
//                 用户自己撤的、登记了没开始而后来补跑的不算(后者另有一行)。
//                 账本给一整段空当只写一行(下一次直接跳到「现在」之后),补跑了一次的也一样 —— 所以按计划把中间的时点一个一个数出来。
//                 没跑成的那一次等着的时候(管家等模型,最长到超时)又到了点的几次也没有行,一样数出来,算同一个原因。
//                 启动后账本还没写、页面先来问的(恢复排在 listen 之后半秒),从任务表里的「下一次」认出同一段空当,第一眼就有,不用等它写。
//   · upcoming —— 从现在起 24 小时里还要触发的条数。
// ────────────────────────────────────────────────────────────────────────────
const SCHEDULER_AHEAD_MS = 24 * 60 * 60 * 1000;
const SCHEDULER_SKIPPED_FOR = Object.freeze({ global_daily_cap: 'full', task_daily_cap: 'full', queue_timeout: 'busy', target_busy: 'busy', no_model: 'noModel',
  steward_busy: 'busy', steward_no_model: 'noModel', steward_model: 'noAnswer', steward_cost: 'cost', steward_off: 'stewardOff', agreed_hold: 'held', agreed_hold_once: 'held' });   // 由管家自己看的(SCHEDULER_NOT_LOOKED)、你说过先别动那条线程的(13s)
const SCHEDULER_GAP_MAX = 500;
async function schedulerNotRun(schedFromMs, schedToMs) {
  if (!schedulerEnabled(await readConfig())) return { tasks: [], upcoming: 0 };
  await schedulerLoad();
  if (!schedulerRuntime.loaded) throw Object.assign(new Error('the table of scheduled tasks cannot be read'), { code: 'scheduler.unavailable' });   // 读不出来不是「没有任务」:13h1 会说这一段没读到
  const now = schedulerClockNow(), found = new Map(), gaps = [], rows = await schedulerReadFireRows(), known = new Set(rows.map(row => row.occurrenceKey)), late = new Set();
  const inside = at => at > schedFromMs && at <= schedToMs, liveOf = taskId => schedulerRuntime.tasks.find(task => task.id === taskId);
  const entryOf = (taskId, title) => {
    if (!found.has(taskId)) found.set(taskId, { taskId: String(taskId || ''), title: '', counts: {}, missed: new Set() });
    const entry = found.get(taskId);
    entry.title = String(title || entry.title);
    return entry;
  };
  // 从 due 那一次到 until 之间到过点、账本里却一行都没有的每一次:它们没有跑,原因是 why(不写 = 错过了)。due 自己怎么样由调用的地方说。先记下有哪几段,最后再数。
  const gap = (...one) => { if (one[4] > schedFromMs) gaps.push(one); };   // until 在你走之前:早就过去了的空当
  for (const row of rows) {
    const at = Date.parse(row.at), due = Date.parse(row.dueAt), outcome = String(row.outcome || '');
    if (row.mode === 'late' && !late.has(row.occurrenceKey)) { late.add(row.occurrenceKey); gap(row.taskId, row.title, row.schedule || liveOf(row.taskId)?.schedule, due, at); }
    else if (row.error === 'interrupted') gap(row.taskId, row.title, row.schedule, due, at);
    if (row.phase !== 'reconciled' || row.again || row.error === SCHEDULER_CARRIED_ON || row.error === SCHEDULER_NOT_STARTED || row.error === SCHEDULER_WITHDRAWN) continue;
    const what = outcome === 'skipped' ? SCHEDULER_SKIPPED_FOR[row.error] || 'missed' : { failed: 'failed', unknown: 'unknown', needs_you: 'needsYou' }[outcome];
    // 没跑成的那一次等着的时候又到了点的几次:没跑,同一个原因。等最长等到这条任务的超时,再往后电脑睡着了,那些是错过的 —— 醒来才跑成的也一样。
    // 手动的那一次不挪日程(13s 收尾):它等着的时候到点的,之后照样补跑,有自己的行。
    if (row.mode !== 'manual') {
      const task = liveOf(row.taskId), plan = row.schedule || task?.schedule, began = Math.max(due, at - (Number(row.durationMs) || 0));
      const most = Math.min(at, began + (task?.policy || SCHEDULER_DEFAULT_POLICY).timeoutMinutes * 60000 + SCHEDULER_ONTIME_SLACK_MS);
      if (outcome === 'skipped' && what !== 'missed') gap(row.taskId, row.title, plan, began, most, what);
      gap(row.taskId, row.title, plan, most, at);
    }
    // 错过的只看几点该跑:那一行往往是你回来之后才写的。有结果的,到点或者出结果的时候你不在都算。
    if (!what || !(inside(due) || ((what !== 'missed' || !due) && inside(at)))) continue;
    const entry = entryOf(row.taskId, row.title);
    if (what === 'missed') entry.missed.add(due || row.occurrenceKey); else entry.counts[what] = (entry.counts[what] || 0) + 1;
  }
  // 账本还没来得及写的空当:上一次关着如意留下的「下一次」早就过了,或者补跑还排着队。会补跑的那一次不算错过。
  for (const task of schedulerRuntime.tasks) {
    const queued = schedulerRuntime.lateQueue.find(row => row.taskId === task.id), due = queued ? queued.dueMs : Date.parse(task.state.nextFireAt);
    if (!task.state.enabled || schedulerRuntime.inFlightTaskIds.has(task.id) || !(now - due > SCHEDULER_ONTIME_SLACK_MS)) continue;
    if (inside(due) && !queued && !known.has(occurrenceKey(task.id, due)) && !missedOccurrence(task, now)?.runLate) entryOf(task.id, task.title).missed.add(due);
    gap(task.id, task.title, task.schedule, due, now);
  }
  let steps = 0;
  for (const [taskId, title, plan, due, until, why] of gaps) {
    let times = 0;
    for (let at = nextFireAt(plan, Math.max(due, schedFromMs)); at != null && at <= Math.min(until, schedToMs) && times < SCHEDULER_GAP_MAX; at = nextFireAt(plan, at), times++) {
      const key = occurrenceKey(taskId, at), entry = known.has(key) ? null : entryOf(taskId, title);
      if (entry && why) { known.add(key); entry.counts[why] = (entry.counts[why] || 0) + 1; } else entry?.missed.add(at);
      if (++steps % 50 === 0) await new Promise(resolve => setImmediate(resolve));   // 每分钟一次的任务能数上几百下:隔一会儿让一让,别的请求照常有人答
    }
    if (times === SCHEDULER_GAP_MAX) entryOf(taskId, title).atLeast = true;
  }
  const tasks = [...found.values()].map(({ missed, ...entry }) => {
    const task = liveOf(entry.taskId);
    if (missed.size) entry.counts.missed = missed.size;
    if (task) { entry.title = task.title; if (!task.state.enabled && task.schedule.kind !== 'once') entry.off = true; }
    return entry;
  });
  const ahead = task => { const due = Date.parse(task.state.nextFireAt); return task.state.enabled && due >= now && due <= now + SCHEDULER_AHEAD_MS; };
  return { tasks, upcoming: schedulerRuntime.tasks.filter(ahead).length };
}

// ────────────────────────────────────────────────────────────────────────────
// 127 波 2-ter(45 号文 §2-ter,以 §2-quinquies 的改判为准):定时任务开线程时的两件事 ——
// SchedulerHooks.prepareThread 的实现。13s 在 createSession 之后、saveSession 之前调它(契约见 06j 头注),
// 本函数只改内存里的 session 与 task 两份对象,落盘由 13s 接着做。
//
// S-a 档位:task.target.tier 非空才动 —— 经 StewardHooks.applyThreadTier(= 13q stewardApplyThreadTier,
//   steward_thread_new 用的【同一个】函数:那一档没配 → 不写 engineRoute、跟随全局;配了但端点已删 → 同样
//   回落并记 steward_thread_model_fallback)。**空就一个字都不碰**:thread_new 不传 tier 时按 strong 套,
//   这里照抄会让「没选档位的任务」悄悄换引擎,破判据 ③「不传 tier 与今天逐字节等价」。
// S-b 工作文件夹:只在 stewardEnabledV1 === true 时做 —— 同文件夹写锁只在那时存在(10 的回合入口),
//   管家关着时三件调度器 e2e 逐字节不变。
//   · task.workdir 仍在工作区候选表里(stewardValidateCwd,与 thread_new 的 cwd 同一道校验)→ 复用;
//     表里有、磁盘上被人删了 → 原地把这个空文件夹建回来再复用(路径本来就是这里派生、表里授权过的那一个;
//     不建的话线程的工具全在一个不存在的目录里失败);
//   · 否则(首次触发 / 用户把那一行从表里删了)→ 照 thread_new 省略 cwd 的既有行为派生:在 Ruyi 根下按
//     任务标题开文件夹并登记进如意自己那张表(stewardDeriveThreadCwd,建目录与登记是一件事;W7 起不进用户的常用工作区),路径记进 task.workdir。
//     **按任务固定,不按次派生**:每日任务第二次触发不会长出 `-2` 目录、也不会在如意那张表里
//     多登记一行;
//   · 根不可用 / 派生失败 / 意外异常 → session.cwd 保持 createSession 落的 defaultWorkspace,回
//     workdir:'fallback' 让 13s 记一条日志,触发本身照跑。
// 为什么住这里:13s 直调 13k 会把 13k 拉进环;13t → 13k / 06i / 00-boot 都是既有的后向边,零新增边。
// ────────────────────────────────────────────────────────────────────────────
async function schedulerPrepareThread(schedRow) {
  const raw = (schedRow && typeof schedRow === 'object') ? schedRow : {};
  const session = (raw.session && typeof raw.session === 'object') ? raw.session : null;
  const task = (raw.task && typeof raw.task === 'object') ? raw.task : null;
  const config = (raw.config && typeof raw.config === 'object') ? raw.config : {};
  const outcome = { tier: '', workdir: '' };
  if (!session || !task) return outcome;

  // ── S-a ──
  const wantedTier = String((task.target && task.target.tier) || '');
  if (wantedTier) {
    try {
      const applied = StewardHooks.applyThreadTier(session, wantedTier, config);
      outcome.tier = String((applied && applied.tier) || '');
    } catch { /* 套不上 = 跟随全局;不连累下面的文件夹,也不反噬触发 */ }
  } else {
    // 133d:没指定档位也不许落到 Agent CLI 上 —— 管家开的线程一律 OpenAI 兼容端点。13t 拼在 13q 之后,直接调(反向边),
    // 不进 StewardHooks(那张表的消费面锁在 09/10/12/13/13d/13g 族,不含本文件)。
    try { stewardEnsureOpenAiRoute(session, config, ''); } catch { /* 同上 */ }
  }

  // ── S-b ──
  if (config.stewardEnabledV1 !== true) return outcome;
  const fallback = reason => ({ ...outcome, workdir: 'fallback', fallbackReason: reason });
  try {
    const kept = String(task.workdir || '');
    if (kept) {
      const check = stewardValidateCwd(kept, config);
      if (check.ok && check.cwd) {
        await fsp.mkdir(check.cwd, { recursive: true });   // 已存在 = 无操作
        session.cwd = check.cwd;
        return { ...outcome, workdir: 'reused' };
      }
    }
    // W7:派生登记进如意自己那张表(不占常用工作区的行),「常用工作区表满」那道回落随之退役。
    if (!stewardCanonWorkspacePath(config.stewardWorkspaceRoot)) return fallback('no_root');
    const derived = await stewardDeriveThreadCwd(task.title, session.id, config, kept);
    if (!derived) return fallback('derive_failed');
    session.cwd = derived;
    task.workdir = derived;
    return { ...outcome, workdir: 'derived' };
  } catch {
    return fallback('error');
  }
}

// ── 延迟绑定注册(先例:13g / 13h 各自往 StewardHooks 上填自己那一份)────────────────────────
// 六个工具沿 13g 的 stewardToolHandler 门控壳(开关 -> 身份 -> 实现 -> 异常兜底);12-tool-dispatch
// 的 handler 仍然只写一行 `StewardHooks.<键>(args, ctx)`,与既有 27 个逐字同型。
Object.assign(StewardHooks, {
  scheduleCreate: stewardToolHandler('steward_schedule_create', stewardImplScheduleCreate),
  scheduleList: stewardToolHandler('steward_schedule_list', stewardImplScheduleList),
  schedulePause: stewardToolHandler('steward_schedule_pause', stewardImplSchedulePause),
  scheduleResume: stewardToolHandler('steward_schedule_resume', stewardImplScheduleResume),
  scheduleRunNow: stewardToolHandler('steward_schedule_run_now', stewardImplScheduleRunNow),
  scheduleDelete: stewardToolHandler('steward_schedule_delete', stewardImplScheduleDelete),
});
// 06j 的两个旁路口(M1 只调用、不实现)在这里落地;第三个键 notRun 是「你不在的时候」那一段的读口(13h1);
// 第四个键是 127 波 2-ter 的开线程前置(档位 + 任务自己的工作文件夹),消费者是 13s 的触发分支。
Object.assign(SchedulerHooks, {
  // 每条任务固定用的文件夹(13j 给别的线程挑文件夹时避开)。只读内存里那张表:这里也会从触发链里被问到,不能再去等装载。
  taskWorkdirs: () => (Array.isArray(schedulerRuntime.tasks) ? schedulerRuntime.tasks : []).map(task => String(task && task.workdir || '')).filter(Boolean),
  onReminderDue: schedulerOnReminderDue,
  onSchedulerNotice: schedulerOnSchedulerNotice,
  notRun: schedulerNotRun,
  prepareThread: schedulerPrepareThread,
  chooseDispatch: schedulerChooseDispatch,
  stewardLook: schedulerStewardLook,
  // 170-8:这条任务一小时之内还会再来 = 巡检那一类(13p stewardIsRound)。一天一次的报告不算,哪怕补跑完离下一次只差半小时:它没话说,用户会以为没跑。
  comesAgainSoon: taskId => {
    const task = schedulerRuntime.tasks.find(row => row.id === taskId), now = schedulerClockNow(), next = task && task.state.enabled ? nextFireAt(task.schedule, now) : null;
    return next != null && next - now <= SCHEDULER_DISPATCH_REUSE_MIN * 60000 && (schedulerMinGapMinutes(task.schedule, now) ?? Infinity) <= SCHEDULER_DISPATCH_REUSE_MIN;
  },
});
