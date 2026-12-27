// ============================================================================
// 第 123 波 M1 §3.2/§3.3/§3.4(37 号文;设计权威 29 号文 §4「调度器」§5「载荷」§10「红线」):
// 定时任务调度器 —— tick、四段触发、启动恢复、上限与熔断、六条 API。
//
// 落点(transport 层,manifest 中位于 13r-event-stream.js 之后、14-main.js 之前;文件名按
// ENGINEERING-SPEC §1 的 ^13[a-z]?- 正则)。
//
// 依赖方向:
//   · 本文件引用的一切(06j 的纯函数、02 的会话存储、04 的 activeChildren/stopSession、
//     07 的 ask 等待表、10 的 runSessionTurn、13i/13j/13k 的既有原语、00-boot 的 RUYI_EVENTS)
//     在 manifest 里都排在它【之前】,全部后向边;
//   · 13-http-router.js 排在本文件【之前】,它那一行 `await handleSchedulerApiRoutes(...)` 是一条
//     **前向边**(13 → 13s),与既有的 13 → 13b/13c/13d 同型 —— 已登记进
//     src/module-dependency-policy.json 的 allowedForwardEdges 并附来路。
//     为什么不走 Hooks 迟绑定:那三条域路由的先例就是直调,路由清册的扫描器也按这个形状认
//     (`await handleXxxApiRoutes(`);再造一个 Hooks 只会让清册多一个看不见的入口。
//     reminder 出箱那一头【必须】走 Hooks(SchedulerHooks,住 06j)—— 填充方 13i 排在 13s 之前。
//
// 红线(29 号文 §10,每条都有锁):
//   ① 无人值守遇 ask 【绝不自动放行】。本文件只把「等多久」换成 config.schedulerAskWaitMinutes,
//      gate 语义一个字不动 —— 到时仍然是拒(子集律:只能拒,永不放行)。
//   ② 任务定义只能由 token 级 API 写入(01b-route-auth 六条全 token;body-token 永远够不着)。
//   ③ 载荷禁止键在 06j 的 normalizeSchedulerTask 里整条拒。
//   ④ 补跑只补一次,永不追赶多次;熔断优先于重试。
//   ⑤ 关闭调度或无任务时【零后台开销、零持久化写入】—— schedulerEnabledV1 !== true 时
//      startScheduler 立即返回(不建目录、不起 interval、不读盘);零任务时不起 interval。
//   ⑥ 进程崩溃后那一次记 unknown,不默认成功、不盲目重发(J11)。
// ============================================================================

// ── 落盘常量 ────────────────────────────────────────────────────────────────
const SCHEDULER_DIR_NAME = 'scheduler';
const SCHEDULER_TASKS_FILE = 'tasks-v1.json';
const SCHEDULER_FIRES_FILE = 'fires-v1.ndjson';
const SCHEDULER_TASKS_SCHEMA = 1;

// ── 运行常量 ────────────────────────────────────────────────────────────────
const SCHEDULER_TICK_MS_DEFAULT = 30000;      // 29 号文 §4:30 s(任务精度是分钟级,不是秒级)
const SCHEDULER_TICK_MS_MIN = 10;             // 只有测试旗能压到这么低
const SCHEDULER_TICK_MS_MAX = 300000;
const SCHEDULER_FIRES_FULL_READ_BYTES = 8 * 1024 * 1024;   // 超过它只读尾窗(同 inbox 口径)
const SCHEDULER_FIRES_TAIL_BYTES = 1024 * 1024;
const SCHEDULER_RUNS_LIMIT_DEFAULT = 5;
const SCHEDULER_RUNS_LIMIT_MAX = 50;
const SCHEDULER_TITLE_IN_FIRE_MAX = 120;
// hunt2-P5:tick 里「迟到多少仍算准点」。生产 tick 30 s,再留出事件循环一时被占、NTP 小幅校时的余量;
// 超过它才是「错过」(机器睡眠/休眠唤醒、时钟大跳),交给 onMissed/graceMinutes 判。
const SCHEDULER_ONTIME_SLACK_MS = 5 * 60000;

// ── 测试旗(§3.4)────────────────────────────────────────────────────────────
// 口径与仓里既有的测试缝逐字同款(05-claude-engine 的 WCW_FAKE_CLAUDE、06g 的
// WCW_RESOURCE_LEASE_TIMEOUT_MS、09-workflow 的 WCW_AGENT_NODE_IDLE_MS):**只读 process.env**,
// 默认缺省即生产行为,不进 config、不进 UI、不落盘。不带旗时下面四个函数各自回落到生产取值 ——
// scheduler.e2e.js 的 A 组钉的就是这一条:四个旗名在整个 src/ 里【只】出现在本文件的这四个
// process.env 读取点,且不带旗时 tickMs 读到的是生产默认 30 s、崩溃钩子一次都不触发。
function schedulerClockNow() {
  const file = process.env.WCW_SCHEDULER_CLOCK_FILE || '';
  if (!file) return Date.now();
  try {
    const value = Number(String(fs.readFileSync(file, 'utf8')).trim());
    if (Number.isFinite(value) && value > 0) return Math.round(value);
  } catch { /* 假时钟文件还没写出来:回落真时钟 */ }
  return Date.now();
}
function schedulerTickMs() {
  const raw = Number(process.env.WCW_SCHEDULER_TICK_MS);
  if (!Number.isFinite(raw)) return SCHEDULER_TICK_MS_DEFAULT;
  return Math.min(SCHEDULER_TICK_MS_MAX, Math.max(SCHEDULER_TICK_MS_MIN, Math.round(raw)));
}
// ask 等待窗口。生产取 config.schedulerAskWaitMinutes(01-config 已钳 [1,240]);测试旗把它压到毫秒级。
// **只改「等多久」,不改「等到了怎么判」** —— 到时仍是拒,见 07-autonomy 的 requestNativePermission。
function schedulerAskWaitMs(schedConfig) {
  const raw = Number(process.env.WCW_SCHEDULER_ASK_WAIT_MS);
  if (Number.isFinite(raw) && raw >= 50) return Math.round(raw);
  const minutes = Number(schedConfig && schedConfig.schedulerAskWaitMinutes);
  const clamped = Number.isFinite(minutes)
    ? Math.min(SCHEDULER_LIMITS.askWaitMinutesMax, Math.max(SCHEDULER_LIMITS.askWaitMinutesMin, Math.round(minutes)))
    : SCHEDULER_LIMITS.askWaitMinutesDefault;
  return clamped * 60000;
}
// 回合超时(task.policy.timeoutMinutes,最小 1 分钟)。测试旗 WCW_SCHEDULER_TIMEOUT_MS 把它压到毫秒级(同上面几个旗:
// 只读 process.env,缺省即生产取值,不进 config、不进 UI、不落盘)。
function schedulerTurnTimeoutMs(schedTask) {
  const raw = Number(process.env.WCW_SCHEDULER_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 50) return Math.round(raw);
  return Math.max(1000, schedTask.policy.timeoutMinutes * 60000);
}
// 崩溃钩子:在四段边界上把服务打死(process.exit(3)),供 scheduler-crash.e2e.js 造真崩溃。
// 四个点名与 §3.2 逐字:after-register / after-dispatch / mid-run / before-reconcile。
function schedulerMaybeCrash(schedPoint) {
  if (String(process.env.WCW_SCHEDULER_CRASH_AT || '') !== String(schedPoint)) return;
  try { logEvent({ kind: 'scheduler_test_crash', point: String(schedPoint) }); } catch { /* 观测不反噬 */ }
  process.exit(3);
}

// ── 运行时(进程内;重启即空,任何要活过重启的事实都在磁盘上)────────────────────────────────
const schedulerRuntime = {
  enabled: false,
  started: false,
  closed: false,        // stopScheduler 之后为真:程序正在关(关掉总开关不走它)
  loaded: false,
  timer: null,
  generation: 0,        // stopScheduler / 关闭总开关自增;在途 tick 发现代际变了就尽快退出
  ticking: false,       // tick 重入闸(防同一个定时器触发两次并发 tick,不再是「等全部到点任务跑完」的闸)
  tasks: [],
  fireSeq: 0,
  firesTailCut: false,  // 启动时从触发日志末尾截掉过半行(schedulerFirePreflight),恢复完就清
  globalRuns: { date: '', count: 0 },
  lateQueue: [],        // [{ taskId, dueMs, mode? }] —— 启动恢复排的补跑,只排一次(29 号文 §4「只补一次」);mode:'manual' = 用户当时要它现在看的那一次
  // C18 已知债修复(见 schedulerDispatchFire 与 schedulerTick 头注):某条任务的回合还没收尾(在跑,
  // 或在 13n 仲裁器里排队/等锁)期间,它的 id 留在这张表里 —— 只活在本进程,tick 据此跳过它,
  // 不再靠「await 到它收尾才看下一条」来防重派单。与 task.state.inFlightRunId(落盘、跨重启认)
  // 双保险:后者在 schedulerFireOnce 的登记段【同步】写下,只覆盖「登记成功之后」那一段;
  // 这张表在【调用前】就写下,连「登记之前」的一小段窗口(比如撞上限的 skipped 分支)也一起挡住。
  inFlightTaskIds: new Set(),
  askedFor: new Set(),   // 正在跑时又被要求「现在就跑」的任务:不跑第二遍,但有人在等这一次的结果(schedulerRunNow 记,回合收尾取走;由管家自己看的在 schedulerRunLook 取走)
  // 启动恢复【只认装载那一刻盘上就有的那些任务】。为什么需要这个集合:调度器起在 boot 探针段
  // (listen 之后 500 ms,见 13-http-router 那一行的理由),而六条 API 在 listen 那一刻就活了 ——
  // 用户/e2e 完全可能在这 500 ms 里建一条任务并把时钟拨过它。那条任务【不是「错过」的】:
  // 它的 nextFireAt 是刚刚按「现在」算出来的,本进程一直在跑,只是还没轮到第一拍。
  // 不区分的话它会被 missedOccurrence 认成错过、以 mode:'late' 补跑 —— 界面上就成了「补跑」,
  // 而事实是准时。(实测:scheduler.e2e 的 B3 当场红成「succeeded/late」。)
  loadedFromDisk: new Set(),
  nextTimesUnsaved: false,   // 装载或换时区时重算的下一次还没落盘
  // hunt2-P6:盘上归一化不过 / 没有 id / 超出 maxTasks 的行。不调度、不上 API,只在写盘时原样带回去 ——
  // 修前装载时跳过、下一次写盘就把它们永久删掉(注释写着「不静默改写用户的定义」,写盘却静默删了)。
  opaqueTasks: [],
  startDeferred: false, // hunt2-P6:startScheduler 撞上读不出来的任务表而没起来(路由闸装载成功后补起)
  // 启动那一刻 schedulerEnabledV1 关着(startScheduler 立即返回、什么都没做)。之后配置里把它打开 ——
  // 01 writeConfig 派的 'config.written'(设置页 / 管家改设置 / API)或路由闸读到开着(手改了 config.json)——
  // 就当场补起,不必重启。stopScheduler(进程收尾)清掉它,收尾之后不再被配置写入唤醒。
  awaitingEnable: false,
  attempts: new Map(),  // occurrenceKey -> 已注册过几次(executionGeneration 的来源)
  lastError: '',
  firedTotal: 0,        // e2e 观测用:本进程一共触发过几次
};
let schedulerTasksChain = Promise.resolve();   // tasks-v1.json 的 per-process 串行写链
let schedulerFiresChain = Promise.resolve();   // fires-v1.ndjson 的 per-process 串行 append 链

function schedulerDir() { return path.join(paths.data, SCHEDULER_DIR_NAME); }
function schedulerTasksPath() { return path.join(schedulerDir(), SCHEDULER_TASKS_FILE); }
function schedulerFiresPath() { return path.join(schedulerDir(), SCHEDULER_FIRES_FILE); }
function schedulerDayKey(schedMs) {
  const d = new Date(schedMs);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function schedulerEnabled(schedConfig) { return !!(schedConfig && schedConfig.schedulerEnabledV1 === true); }

// A library revision is selected at creation/edit time, then kept as ordinary
// scheduler data under the existing tasks owner and encrypted fire journal.
function schedulerNormalizePlaybookPayload(raw) {
  if (!raw.playbookId || !raw.revision) return schedulerFail('invalid_request', 'payload.kind must be one of reminder/prompt, or playbook with a selected saved template revision');
  const template = StewardHooks.normalizePlaybook(raw.template);
  if (!template || raw.playbookId !== template.id || raw.revision !== template.revision) return schedulerFail('playbook_changed', 'the template changed; select it again');
  const values = raw.values;
  if (!values || typeof values !== 'object' || Array.isArray(values)) return schedulerFail('playbook_inputs_invalid', 'complete the template inputs');
  const declared = new Set(template.inputs.map(input => input.key));
  if (declared.size !== template.inputs.length) return schedulerFail('playbook_inputs_invalid', 'each template input must have a unique name');
  if (Object.keys(values).some(key => !declared.has(key))) return schedulerFail('playbook_inputs_invalid', 'an input is no longer part of the template');
  const boundValues = {};
  for (const input of template.inputs) {
    const value = values[input.key] === undefined ? '' : values[input.key];
    if (typeof value !== 'string' || value.length > 4000 || (input.required && !value.trim())) return schedulerFail('playbook_inputs_invalid', 'complete the required inputs: ' + input.label);
    if (value && input.type !== 'text' && (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value) || /[\r\n]/.test(value))) return schedulerFail('playbook_inputs_invalid', 'choose a full ' + input.type + ' path: ' + input.label);
    boundValues[input.key] = value;
  }
  if (!Array.isArray(raw.checks) || !raw.checks.length || raw.checks.length > 8 || raw.checks.some(check => typeof check !== 'string' || !check.trim() || check.length > 300)) return schedulerFail('playbook_checks_required', 'add at least one acceptance condition');
  const checks = raw.checks.map(check => check.trim());
  const prompt = stewardAssemblePlaybookPrompt(template, boundValues)
    + '\n\n[Acceptance conditions / 验收条件]\n' + checks.map((check, index) => (index + 1) + '. ' + check).join('\n')
    + '\nReport the actual result and evidence; say clearly when blocked, incomplete or unchanged. / 说明实际结果与证据，明确受阻、未完成或无变化。';
  return { ok: true, payload: { kind: 'playbook', playbookId: template.id, revision: template.revision, template, values: boundValues, checks, text: prompt } };
}
SchedulerHooks.normalizePlaybookPayload = schedulerNormalizePlaybookPayload;

async function schedulerBindPlaybookBody(body, current = null) {
  if (!body || !body.payload || body.payload.kind !== 'playbook') return body;
  const requested = body.payload;
  if (current && current.payload.kind === 'playbook' && requested.playbookId === current.payload.playbookId && requested.revision === current.payload.revision) {
    return { ...body, payload: { ...requested, template: current.payload.template } };
  }
  const template = (await StewardHooks.loadAllPlaybooks()).find(row => row.id === requested.playbookId);
  if (!template || requested.revision !== template.revision) return { ...body, payload: { ...requested, template: null } };
  return { ...body, payload: { ...requested, template } };
}
function schedulerOccurrenceSnapshot(task) {
  return JSON.parse(JSON.stringify({ id: task.id, title: task.title, revision: task.revision, schedule: task.schedule,
    payload: task.payload, target: task.target, autonomy: task.autonomy, policy: task.policy, ...(task.workdir ? { workdir: task.workdir } : {}) }));
}

// 事件:任务或 fires 变了。13r 只转发,不承载正文(§6.1 红线)—— 帧里只有「哪条任务、到了哪一段、
// 什么结果」,标题与文案都不进这条线(前端从 GET /api/scheduler/tasks 那一份拿)。
function schedulerEmitChanged(schedTaskId, schedPhase, schedOutcome) {
  try {
    RUYI_EVENTS.emit('schedule.changed', {
      taskId: String(schedTaskId || ''),
      phase: String(schedPhase || ''),
      outcome: String(schedOutcome || ''),
    });
  } catch { /* 观测绝不反噬触发 */ }
}
// 旁路回调(SchedulerHooks 住 06j)。未填充 = 无操作;填充方抛错就地吞掉。
function schedulerNotify(schedHookName, schedRow) {
  try {
    const hook = SchedulerHooks[schedHookName];
    if (typeof hook === 'function') return Promise.resolve(hook(schedRow)).catch(() => null);
  } catch { /* ignore */ }
  return Promise.resolve(null);
}

// Task definitions are live in memory, but encrypted storage authority remains
// current on warm API/tick paths. Never export a cached key into the scheduler.
const SCHEDULER_TASK_ENGINEERING_BYTES = 256 * 1024 * 1024;
const schedulerIsWorkDataError = error => String(error?.code || '').startsWith('work_data');
function schedulerStorageFailure(suffix) {
  return Object.assign(new Error('work_data.scheduler_' + suffix), { code: 'work_data.scheduler_' + suffix, apiCode: 'work_data.scheduler_' + suffix, statusCode: 503 });
}
function schedulerTaskStore(operation, metadata = {}) {
  return WorkDataStore.createText({
    file: schedulerTasksPath, purpose: 'task', schema: SCHEDULER_TASKS_SCHEMA,
    scopeId: 'scheduler', recordId: 'scheduler-tasks', chunked: true,
    maxPlaintextBytes: SCHEDULER_TASK_ENGINEERING_BYTES,
    keys: operation.keys, enabled: () => operation.enabled,
    writeJson: atomicWriteJson,
    validateSealedText: text => {
      let parsed; try { parsed = JSON.parse(text); } catch { return false; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
        || parsed.schema !== SCHEDULER_TASKS_SCHEMA || !Array.isArray(parsed.tasks)) return false;
      metadata.sealed = true; return true;
    },
  });
}
async function withSchedulerTaskOperation(work, supplied = null) {
  if (supplied) return work(supplied);
  let config;
  try { config = await readConfig(); }
  catch { throw Object.assign(new Error('work_data_store.switch_unavailable'), { code: 'work_data_store.switch_unavailable', apiCode: 'work_data_store.switch_unavailable', statusCode: 503 }); }
  let pending = null, failed = false;
  const credential = () => pending || (pending = WorkDataStore.acquireSnapshot());
  const operation = { enabled: config.workDataEncryptionV1 === true, credential,
    keys: { snapshot: async () => { const lease = await credential(); return { key: lease.key, instanceId: lease.instanceId, release: () => {} }; } },
  };
  try {
    // ON legacy/plain warm state still needs current key authority. This never
    // creates a key; OFF ordinary files retain their zero-unlock behavior.
    if (operation.enabled) await credential();
    return await work(operation);
  } catch (error) { failed = true; throw error; }
  finally {
    let lease; try { if (pending) lease = await pending; } catch { /* original failure wins */ }
    if (lease) { try { await lease.release(); } catch (error) { if (!failed) throw error; } }
  }
}
const schedulerLocalZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function schedulerTaskPayload() {
  return { schema: SCHEDULER_TASKS_SCHEMA, updatedAt: new Date(schedulerClockNow()).toISOString(), localZone: schedulerLocalZone(),
    globalRuns: schedulerRuntime.globalRuns, tasks: [...schedulerRuntime.tasks, ...schedulerRuntime.opaqueTasks] };
}
function schedulerTaskEncodingPreflight(payload, operation, growthBytes = 0) {
  const text = JSON.stringify(payload, null, 2); // exact OFF atomicWriteJson object serialization
  if (operation.enabled && Buffer.byteLength(text, 'utf8') + growthBytes > SCHEDULER_TASK_ENGINEERING_BYTES) throw schedulerStorageFailure('tasks_limit');
  return text;
}
async function schedulerAuthenticateLoaded() {
  return withSchedulerTaskOperation(async operation => {
    try { await schedulerTaskStore(operation).read(); }
    catch (error) { if (error?.code !== 'ENOENT') throw error; }
  });
}
// Only normalized live rows are copied (at most maxTasks); payload strings and opaque
// definitions are shared. Roll back unpublished mutations without replacing task identities.
function schedulerTaskSnapshot() {
  return { tasks: schedulerRuntime.tasks.slice(), rows: schedulerRuntime.tasks.map(task => [task, { ...task, state: { ...task.state } }]),
    globalRuns: schedulerRuntime.globalRuns, localZone: schedulerRuntime.localZone, nextTimesUnsaved: schedulerRuntime.nextTimesUnsaved, loadedFromDisk: schedulerRuntime.loadedFromDisk, lateQueue: schedulerRuntime.lateQueue.slice() };
}
function schedulerRestoreTaskSnapshot(snapshot) {
  for (const [task, previous] of snapshot.rows) {
    for (const key of Object.keys(task)) if (!Object.hasOwn(previous, key)) delete task[key];
    Object.assign(task, previous);
  }
  schedulerRuntime.tasks = snapshot.tasks;
  schedulerRuntime.globalRuns = snapshot.globalRuns;
  schedulerRuntime.localZone = snapshot.localZone;
  schedulerRuntime.nextTimesUnsaved = snapshot.nextTimesUnsaved;
  schedulerRuntime.loadedFromDisk = snapshot.loadedFromDisk;
  schedulerRuntime.lateQueue = snapshot.lateQueue;
}
async function schedulerTaskAdmission(work, growthBytes = 0) {
  // The existing tasks chain owns both admission and publication. A borrowed operation
  // saves directly inside it, so nested writes cannot deadlock or outlive their lease.
  const next = schedulerTasksChain.catch(() => {}).then(() => withSchedulerTaskOperation(async operation => {
    const metadata = {};
    try { await schedulerTaskStore(operation, metadata).read(); }
    catch (error) { if (error?.code !== 'ENOENT') throw error; }
    if (metadata.sealed && !operation.enabled) throw Object.assign(new Error('work_data_store.downgrade_refused'), { code: 'work_data_store.downgrade_refused', apiCode: 'work_data_store.downgrade_refused', statusCode: 503 });
    schedulerTaskEncodingPreflight(schedulerTaskPayload(), operation, growthBytes);
    const snapshot = schedulerTaskSnapshot();
    operation.committed = false;
    try {
      // Convert old deadlines before an edit can add any calculated in the current zone.
      if (schedulerRuntime.localZone !== schedulerLocalZone()) schedulerRealign(schedulerClockNow());
      return await work(operation);
    } catch (error) { if (!operation.committed) schedulerRestoreTaskSnapshot(snapshot); throw error; }
  }));
  schedulerTasksChain = next.catch(() => {});
  return next;
}


// ── 落盘:tasks-v1.json(atomicWriteJson)────────────────────────────────────────────────────
async function schedulerReadTasksFile() {
  const file = schedulerTasksPath(), empty = { tasks: [], globalRuns: { date: '', count: 0 }, missing: false };
  const unreadable = error => ({ ...empty, unreadable: true, code: String((error.cause && error.cause.code) || error.code || 'EREAD') });
  let text;
  // hunt2-P6:只有 ENOENT 才是「还没有任务表」。修前任何读失败(Windows 上杀软/备份软件短暂持锁的
  // EBUSY/EPERM、句柄耗尽)都答成 missing:true,调度器按空表装载 —— 下一次 schedulerSaveTasks 就把
  // 用户整张任务表冲成空的。瞬时错误先有界重试(01 readForUpdate),仍失败回 unreadable:schedulerLoad 不置 loaded、不许写盘。
  try { text = await readForUpdate(file, () => withSchedulerTaskOperation(operation => schedulerTaskStore(operation).read())); }
  catch (error) { if (schedulerIsWorkDataError(error)) throw error; return unreadable(error); }
  if (text === undefined) return { ...empty, missing: true };
  const parsed = safeJsonParse(text, null);   // 记事本存过的文件开头带 BOM,照样读得懂
  if (!parsed || parsed.schema !== SCHEDULER_TASKS_SCHEMA || !Array.isArray(parsed.tasks)) {
    // 隔离而不是就地丢:用户的任务定义是他自己写下的东西,坏了要留一份原件给他捞。存不下来就按「读不了」处理:不装载、不写盘 ——
    // 修前改名失败也按空表启动,下一次写盘就盖掉了唯一的一份;第二次坏掉还会盖掉第一次留下的 .corrupt。
    // 存好之后把原处的删掉 —— 留在原地会永远报「存在但读不出来」。删不掉也不要紧:留底已经有了。
    let copy;
    try { copy = path.basename(await keepDamagedCopy(file)); } catch (error) { return unreadable(error); }
    await fsp.unlink(file).catch(() => {});
    schedulerRuntime.lastError = 'tasks-v1.json 损坏或版本不符,已隔离为 ' + copy + ',本次按空表启动';
    try { logEvent({ kind: 'scheduler_tasks_corrupt', detail: schedulerRuntime.lastError }); } catch { /* ignore */ }
    return empty;
  }
  const runs = (parsed.globalRuns && typeof parsed.globalRuns === 'object') ? parsed.globalRuns : {};
  return {
    tasks: parsed.tasks, localZone: typeof parsed.localZone === 'string' ? parsed.localZone : '',
    globalRuns: { date: String(runs.date || ''), count: Math.max(0, Number(runs.count) || 0), ...(runs.told === true ? { told: true } : {}) },
    missing: false,
  };
}
// 写盘。**零任务时也要写**(用户刚把最后一条删掉,那份空表就是事实);但 startScheduler 在
// schedulerEnabledV1 关时压根不会走到这里(红线⑤:关着一个字节都不写)。
function schedulerSaveTasks(operation = null) {
  if (!schedulerRuntime.loaded) {
    try { logEvent({ kind: 'scheduler_save_refused', reason: 'not_loaded' }); } catch { /* diagnostic only */ }
    return Promise.resolve();
  }
  const payload = schedulerTaskPayload();
  const write = async scope => {
    const value = await schedulerTaskStore(scope).write(schedulerTaskEncodingPreflight(payload, scope));
    scope.committed = true;
    schedulerRuntime.nextTimesUnsaved = false;
    return value;
  };
  if (operation) return write(operation);
  const next = schedulerTasksChain.catch(() => {}).then(() => withSchedulerTaskOperation(write));
  schedulerTasksChain = next.catch(() => {});
  return next;
}

// ── 落盘:fires-v1.ndjson(append-only;共享物理序号与认证窗口)──────────────────
function schedulerFireRowValid(row) {
  return !!row && typeof row === 'object' && !Array.isArray(row)
    && Number.isSafeInteger(Number(row.seq)) && SCHEDULER_PHASES.includes(String(row.phase || ''));
}
function schedulerFireJournal() {
  return WorkDataJournals.create({ file: schedulerFiresPath,
    context: { kind: 'scheduler-fires', sessionId: 'scheduler-global' },
    enabled: async () => (await readConfig()).workDataEncryptionV1 === true,
    writeJson: atomicWriteJson,
    validateSealedLine: text => { try { return schedulerFireRowValid(JSON.parse(text)); } catch { return false; } },
    onRollbackFailure: () => { schedulerRuntime.lastError = 'work_data_journal.recovery_required'; },
  });
}
function withSchedulerFireLock(work) {
  const next = schedulerFiresChain.catch(() => {}).then(work);
  schedulerFiresChain = next.catch(() => {});
  return next;
}
// Must be called under the task owner: Tasks -> Fires is the sole nested lock
// order. UI reads cannot acknowledge recovery or publish new business counters.
// 同一个时点真的试过几次:登记一次算一次,登记了却没来得及开始的(恢复时记 not_started)不算 —— 否则模板任务补跑时会被当成「做过了」跳过。
// again:还是那一次,只是退回「还没开始」(schedulerRunLook),不多算。
function schedulerCountAttempt(attempts, row) {
  const key = String((row && row.occurrenceKey) || ''), n = attempts.get(key) || 0;
  if (!key) return;
  if (row.phase === 'registered') { if (row.again !== true) attempts.set(key, n + 1); }
  else if (row.phase === 'reconciled' && row.error === SCHEDULER_NOT_STARTED) { if (n > 1) attempts.set(key, n - 1); else attempts.delete(key); }
}
// cut:false —— 启动恢复用:那半行先留着,到恢复自己追加第一行时才截(连同「不明」一起落盘)。先截掉、随后又没写成,下一次启动就看不出
// 历史曾经断过,会把派出去过的那一次当成「还没开始」再跑一遍。
async function schedulerFirePreflight({ cut = true } = {}) {
  return withSchedulerFireLock(() => {
    const journal = schedulerFireJournal();
    return journal.withOperation(async operation => {
      if (journal.recoveryPending()) {
        let maxSeq = 0;
        const attempts = new Map();
        const proof = await journal.readWindow(0, 0, text => {
          let row; try { row = JSON.parse(text); } catch { return; }
          if (!schedulerFireRowValid(row)) return;
          maxSeq = Math.max(maxSeq, Number(row.seq));
          schedulerCountAttempt(attempts, row);
        }, false, null, operation);
        const previousSeq = schedulerRuntime.fireSeq, previousAttempts = schedulerRuntime.attempts;
        schedulerRuntime.fireSeq = Math.max(previousSeq, maxSeq);
        schedulerRuntime.attempts = attempts;
        try { await journal.acknowledgeRecovery(proof.recoveryTicket); }
        catch (error) { schedulerRuntime.fireSeq = previousSeq; schedulerRuntime.attempts = previousAttempts; throw error; }
      }
      const state = await journal.preflight(operation);
      // 断电留下的半行:追加时本来就会截掉它,但崩溃后的恢复要先把历史读一遍,留着它就读不下去、定时任务再也起不来。
      // 截掉的那半行也许正是「已经派出去了」:记下来,恢复时不把这样的登记当成「还没开始」再跑一遍。日志只是这一刻写不了,不拦启动:下一次追加还会截。
      if (cut && !operation.enabled && state.tornBytes) { schedulerRuntime.firesTailCut = true; await repairMissionChangeTornTail(schedulerFiresPath()).catch(() => {}); }
    });
  });
}
function schedulerAppendFire(schedRow) {
  const at = new Date(schedulerClockNow()).toISOString();
  // 补跑、错过、被打断、没跑成的那一行只有一行,不管中间过去了几个时点。那一刻的计划跟着记下:一共没跑几次由 13t schedulerNotRun 照它数,之后改了计划也不会数错。
  const plan = schedRow.mode === 'late' || schedRow.error === 'interrupted' || schedRow.outcome === 'skipped' ? schedulerRuntime.tasks.find(task => task.id === schedRow.taskId)?.schedule : null;
  const write = () => {
    const journal = schedulerFireJournal();
    return journal.withOperation(async operation => {
      await journal.preflight(operation);
      const seq = schedulerRuntime.fireSeq + 1, row = { seq, at, ...schedRow, ...(plan ? { schedule: plan } : {}) };
      const file = schedulerFiresPath(), text = JSON.stringify(row);
      await journal.append([text], async () => {
        await fsp.mkdir(schedulerDir(), { recursive: true });
        await repairMissionChangeTornTail(file);
        await fsp.appendFile(file, text + '\n', 'utf8');
      }, operation);
      schedulerRuntime.fireSeq = seq;
      return row;
    });
  };
  // 日志只是这一刻被别的程序占着(杀毒、备份):等一等再写。没写成的那半截 journal.append 已经收回,不会写出两行。
  return withSchedulerFireLock(async () => {
    for (let attempt = 0; ; attempt++) {
      try { return await write(); }
      catch (error) { if (!STORAGE_READ_TRANSIENT.has(String(error?.code || '')) || attempt >= 4) throw error; await new Promise(resolve => setTimeout(resolve, 20 + attempt * 40)); }
    }
  });
}
function schedulerReadFiresText() {
  return withSchedulerFireLock(() => schedulerFireJournal().readWindow(
    SCHEDULER_FIRES_FULL_READ_BYTES, SCHEDULER_FIRES_TAIL_BYTES, null, false,
    () => readPlainTail(schedulerFiresPath(), SCHEDULER_FIRES_FULL_READ_BYTES, SCHEDULER_FIRES_TAIL_BYTES)));
}
// 坏行/尾部半行一律跳过(append-only 日志的既有纪律)。
async function schedulerReadFireRows() {
  const { text, droppedHead } = await schedulerReadFiresText();
  const lines = String(text || '').split('\n');
  const rows = [];
  for (let i = droppedHead ? 1 : 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    let row = null;
    try { row = JSON.parse(line); } catch { row = null; }
    if (!schedulerFireRowValid(row)) continue;
    rows.push(row);
  }
  return rows;
}

// ── 装载与启动恢复 ──────────────────────────────────────────────────────────
const schedulerOnceSpent = task => task.schedule.kind === 'once' && task.state.nextFireAt === '';
// 归一化会【现算】nextFireAt(见 06j 的 ⑥ 段),而启动恢复恰恰要看磁盘上那个【旧的】nextFireAt
// (它 <= 现在 就等于「那一刻没人来触发」)。所以装载时归一化之后要把两个字段按盘上的值放回去。
// 这一步不能省:省了就永远算不出「错过」,J10 会静默变成「从不补跑」。
function schedulerRestorePersistedState(schedTask, schedRawTask, stored) {
  const rawState = (schedRawTask && schedRawTask.state && typeof schedRawTask.state === 'object') ? schedRawTask.state : {};
  const persistedNext = Date.parse(String(rawState.nextFireAt || ''));
  if (Number.isFinite(persistedNext)) { schedTask.state.nextFireAt = new Date(persistedNext).toISOString(); stored.push(schedTask); }
  else if (rawState.nextFireAt === '' && schedTask.schedule.kind === 'once') schedTask.state.nextFireAt = '';
  // 恢复备份 / 换回旧数据时时点被拿掉了(13bl dropDueTimes),这里的是刚按「现在」算的。启动恢复要把它落盘一次,
  // 否则每次启动都重算,关着机错过的那一次就永远认不出来。
  else if (schedTask.state.nextFireAt) schedulerRuntime.nextTimesUnsaved = true;
  const persistedUpdated = Date.parse(String(schedRawTask && schedRawTask.updatedAt));
  if (Number.isFinite(persistedUpdated)) schedTask.updatedAt = new Date(persistedUpdated).toISOString();
  for (const key of ['queuedOccurrence', 'inFlightSnapshot']) {
    if (!rawState[key]) continue;
    const snapshot = key === 'queuedOccurrence' ? rawState[key].snapshot : rawState[key];
    const checked = normalizeSchedulerTask(snapshot, 0);
    if (!checked.ok || checked.task.id !== schedTask.id || (key === 'queuedOccurrence' && !Number.isFinite(Number(rawState[key].dueMs)))) throw schedulerStorageFailure('snapshot_invalid');
    schedTask.state[key] = JSON.parse(JSON.stringify(rawState[key]));
  }
  return schedTask;
}
async function schedulerLoad() {
  // Cold publication and warm readers share admission's existing owner. Otherwise
  // a late first-load could discard a concurrent CRUD, or expose a tentative write.
  const next = schedulerTasksChain.catch(() => {}).then(async () => {
    if (schedulerRuntime.loaded) { await schedulerAuthenticateLoaded(); return; }
    const now = schedulerClockNow();
    const file = await schedulerReadTasksFile();
    if (file.unreadable) {
      // hunt2-P6:不置 loaded —— 路由闸据此答 503、写盘被拒;下一次路由请求会再试着装载。
      schedulerRuntime.lastError = 'tasks-v1.json 暂时读不出来(' + file.code + '),调度器未装载,任务表原样保留';
      try { logEvent({ kind: 'scheduler_tasks_unreadable', code: file.code }); } catch { /* ignore */ }
      return null;
    }
    const tasks = [], stored = [];
    const opaque = [];
    for (const rawTask of file.tasks) {
      const normalized = normalizeSchedulerTask(rawTask, now);
      // 坏行 / 没有 id 的行 / 超出上限的行:不调度,但原样留着写回去(不静默改写用户的定义)。
      if (!normalized.ok || !normalized.task.id || tasks.length >= SCHEDULER_LIMITS.maxTasks) { opaque.push(rawTask); continue; }
      tasks.push(schedulerRestorePersistedState(normalized.task, rawTask, stored));
    }
    // fires 的单调 seq 与「同 occurrence 试过几次」都从盘上的账重建 —— 进程内计数器不跨重启。
    const rows = await schedulerReadFireRows();
    let maxSeq = 0;
    const attempts = new Map();
    for (const row of rows) {
      const seq = Number(row.seq) || 0;
      if (seq > maxSeq) maxSeq = seq;
      schedulerCountAttempt(attempts, row);
    }
    schedulerRuntime.tasks = tasks;
    schedulerRuntime.localZone = file.localZone;
    schedulerRuntime.opaqueTasks = opaque;
    schedulerRuntime.loadedFromDisk = new Set(tasks.map(task => task.id));
    schedulerRuntime.globalRuns = file.globalRuns;
    schedulerRuntime.fireSeq = maxSeq;
    schedulerRuntime.attempts = attempts;
    schedulerRealign(now, stored);
    schedulerRuntime.loaded = true;
    return rows;
  });
  schedulerTasksChain = next.catch(() => {});
  return next;
}

// 一个错过的时点按策略【不补】:记一行 reconciled/skipped(mode:'late')并通知。启动恢复与 tick(hunt2-P5)共用。
async function schedulerRecordMissedSkip(task, missed, now) {
  const next = nextFireAt(task.schedule, schedulerAgainOf(task, missed.dueMs)?.dueMs ?? now);
  delete task.state.again;
  task.state.nextFireAt = next == null ? '' : new Date(next).toISOString();
  const reason = missed.withinGrace ? 'policy_skip' : 'grace_expired';
  await schedulerAppendFire({
    taskId: task.id,
    title: String(task.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX),
    occurrenceKey: missed.occurrenceKey,
    dueAt: new Date(missed.dueMs).toISOString(),
    runId: '',
    executionGeneration: 0,
    mode: 'late',
    phase: 'reconciled',
    outcome: 'skipped',
    error: reason,
    ...(task.payload.kind === 'playbook' ? { snapshot: schedulerOccurrenceSnapshot(task) } : {}),
  });
  void schedulerNotify('onSchedulerNotice', {
    kind: 'skipped', taskId: task.id, title: task.title,
    occurrenceKey: missed.occurrenceKey, mode: 'late', at: new Date(now).toISOString(),
    reason,
  });
  schedulerEmitChanged(task.id, 'reconciled', 'skipped');
  return next;
}

// 启动恢复(§3.2)。两件事,顺序不能反:
//   ① 崩溃残留 —— 有 inFlightRunId 且 fires 里那个 run 没有 reconciled 行 → 补一条 unknown。
//      **那一次 occurrence 就此消费掉**(nextFireAt 推过它),否则重启会把同一个 occurrence 再触发
//      一遍 —— 而它上一次可能已经真的动过文件了(J11「不重发」)。
//      只登记、还没派出去的例外:什么都没做过,按「错过」走 ②(见 ① 里那一段)。
//   ② 错过的时点 —— 必须排在 ① 之后:被崩溃消费掉的那个时点不该再算作「错过」。
async function schedulerRetireSessionTurn(taskId, runId, entry) {
  if (!entry.sessionId) return null; // no dispatched session was durably identified
  const head = await loadSession(entry.sessionId);
  if (!head) return null; // deleted session; never create or guess another target
  const last = head.stewardLastTurn, receipt = sessionSchedulerTurnReceipt(last?.scheduler);
  if (!receipt) return { sessionId: head.id, legacyTurnThrough: Number.isSafeInteger(entry.legacyTurnThrough) ? entry.legacyTurnThrough : Math.max(0, Number(head.turnSeq) || 0) };
  if (receipt.taskId !== taskId || receipt.runId !== runId || receipt.occurrenceKey !== entry.occurrenceKey) return null;
  const identity = { sessionId: head.id, turnSeq: Number(last.seq) };
  if (receipt.state !== 'pending') return identity; // real settled result / prior durable unknown
  const current = await updateSessionMeta(head.id, { stewardLastTurn: { ...last, ok: false, aborted: false,
    errorClass: 'scheduler_unknown', scheduler: { ...receipt, state: 'unknown' } } },
  { waitForCommit: true, preserveSchedulerPendingIfBusy: true, expectedSchedulerOutcome: { ...receipt, seq: Number(last.seq) } });
  // Busy recovery preserves the original durable pending head; the fire below
  // records unknown with this same identity, without claiming a head rewrite.
  if (!current) throw Object.assign(new Error('Scheduler recovery outcome was not committed'), { code: 'SCHEDULER_OUTCOME_UNCERTAIN' });
  return identity;
}
function schedulerRecoveryEntries(rows, byRun = new Map()) {
  for (const row of rows) {
    const runId = String(row.runId || ''); if (!runId) continue;
    const entry = byRun.get(runId) || { runId, occurrenceKey: '', dueAt: '', mode: 'ontime', reconciled: false };
    for (const key of ['taskId', 'occurrenceKey', 'dueAt', 'mode', 'sessionId', 'phase', 'outcome']) if (row[key]) entry[key] = String(row[key]);
    if (row.snapshot) entry.snapshot = row.snapshot;
    if (Number.isSafeInteger(row.legacyTurnThrough) && row.legacyTurnThrough >= 0) entry.legacyTurnThrough = row.legacyTurnThrough;
    if (Number.isSafeInteger(row.turnSeq) && row.turnSeq > 0) entry.turnSeq = row.turnSeq;
    if (row.phase === 'reconciled') entry.reconciled = true;
    if (row.asked === true) entry.asked = true;
    byRun.set(runId, entry);
  }
  return byRun;
}
async function schedulerReadRecoveryEntries(sessionId = '', runIds = null) {
  // History's bounded UI tail cannot prove that an old association is absent.
  // Use the original authenticated full visitor, retaining only matching runs.
  return withSchedulerFireLock(() => {
    const journal = schedulerFireJournal();
    return journal.withOperation(async operation => {
      const wanted = new Set(runIds || []), byRun = new Map();
      const scan = async visit => {
        const proof = await journal.readWindow(0, 0, text => {
          if (!String(text).trim()) return;
          const row = safeJsonParse(text, null);
          if (!schedulerFireRowValid(row)) {
            // 收拾自己的任务(runIds)时,历史里有一行读不懂不能让定时任务从此再也起不来(修前每次启动都停在这里):跳过它,
            // 只是不再断言哪一次「还没开始」(byRun.incomplete → 那一次记「不明」,不重做)。
            if (runIds) { byRun.incomplete = true; return; }
            throw schedulerStorageFailure('fire_history_incomplete');
          }
          visit(row);
        }, false, null, operation);
        // 末尾只有半行(断电):收拾自己的任务时同样只是「不敢断言还没开始」,不停在这里。
        if (proof.tornBytes) { if (runIds && !operation.enabled) byRun.incomplete = true; else throw schedulerStorageFailure('fire_history_incomplete'); }
        return proof;
      };
      const first = runIds ? null : await scan(row => { if (row.sessionId === sessionId && row.runId) wanted.add(String(row.runId)); });
      if (!wanted.size) return byRun;
      const proof = await scan(row => { if (wanted.has(String(row.runId || ''))) schedulerRecoveryEntries([row], byRun); });
      if (first && (first.stamp !== proof.stamp || first.digest !== proof.digest)) throw schedulerStorageFailure('fire_history_changed');
      return byRun;
    });
  });
}
async function schedulerSessionTurnAdmission(head, { interactive = false } = {}) {
  const seq = Math.max(0, Number(head?.turnSeq) || 0), last = head?.stewardLastTurn;
  if (!seq || Number(last?.seq) >= seq && !['pending', 'unknown'].includes(last?.scheduler?.state)) return true;
  if (Number(last?.seq) === seq && ['pending', 'unknown'].includes(last?.scheduler?.state)) return false;
  // Ordinary sessions on installations with no scheduler history never load
  // task/key owners or create a scheduler directory merely to check a turn.
  try { await fsp.stat(schedulerFiresPath()); } catch (error) { if (error.code === 'ENOENT') return true; throw error; }
  await schedulerLoad();
  return schedulerTaskAdmission(async () => {
    await schedulerFirePreflight();
    // Missing is empty; every other read/key failure must hold the old cursor.
    try { await fsp.stat(schedulerFiresPath()); } catch (error) { if (error.code === 'ENOENT') return true; throw error; }
    let allowed = true;
    let entries;
    try { entries = await schedulerReadRecoveryEntries(head.id); }
    catch (error) {
      // A manual turn can proceed without acknowledging an older ambiguous turn.
      // Polling, scheduled recovery and all key/storage failures remain strict.
      if (!interactive || error?.code !== 'work_data.scheduler_fire_history_incomplete') throw error;
      logEvent({ kind: 'scheduler_history_incomplete_manual_turn', sessionId: head.id, turnSeq: seq });
      return false;
    }
    for (const entry of entries.values()) {
      if (entry.sessionId !== head.id || entry.reconciled && entry.outcome !== 'unknown') continue;
      const receipt = sessionSchedulerTurnReceipt(last?.scheduler);
      if (entry.turnSeq && entry.turnSeq !== seq || receipt && receipt.runId === entry.runId && Number(last.seq) !== seq) continue;
      let through = entry.legacyTurnThrough;
      if (!Number.isSafeInteger(through)) {
        // This bounds ambiguity observed in an old head; it does NOT assert
        // that its current assistant/turn was executed by this scheduled run.
        through = seq;
        await schedulerAppendFire({ taskId: entry.taskId, runId: entry.runId, occurrenceKey: entry.occurrenceKey,
          dueAt: entry.dueAt, mode: entry.mode, phase: entry.reconciled ? 'reconciled' : entry.phase || 'running',
          ...(entry.reconciled ? { outcome: 'unknown', error: 'interrupted' } : {}), sessionId: head.id,
          legacyTurnThrough: through, ...(entry.snapshot ? { snapshot: entry.snapshot } : {}) });
      }
      if (seq <= through) allowed = false;
    }
    return allowed;
  });
}
SchedulerHooks.sessionTurnAdmission = schedulerSessionTurnAdmission;
// 登记时预扣的两份当日计数退回去(什么都没跑,不该占今天的上限)。
function schedulerRefundRun(task, day) {
  if (task.state.runsToday && task.state.runsToday.date === day) task.state.runsToday = { ...task.state.runsToday, count: Math.max(0, task.state.runsToday.count - 1) };
  if (schedulerRuntime.globalRuns.date === day) schedulerRuntime.globalRuns = { ...schedulerRuntime.globalRuns, count: Math.max(0, schedulerRuntime.globalRuns.count - 1) };
}
// ── 一天的上限(29 号文 §4;170-2 起跟着时间表)。没满回 null,满了回 { error, limit }。
//   · 全部任务合计 200(globalRunsPerDay),哪一种起跑都算;
//   · 任务写着自己的次数(24 以外的数,见 06j maxRunsPerDayDefault):每一次都算在里面,到数为止。登记时的快照里写得更小,照小的;
//   · 没写:到点的次次都跑,最多 200。手动的和补跑的不在时间表里,另留 24 次的余地 —— 它们不会把后面到点的挤掉。
function schedulerDayFull(schedTask, schedSnapshot, schedMode, schedNowMs) {
  if (schedulerRuntime.globalRuns.count >= SCHEDULER_LIMITS.globalRunsPerDay) return { error: 'global_daily_cap', limit: SCHEDULER_LIMITS.globalRunsPerDay };
  const ownLimits = [schedTask, schedSnapshot].map(row => row.policy.maxRunsPerDay).filter(value => value !== SCHEDULER_LIMITS.maxRunsPerDayDefault);
  const limit = ownLimits.length ? Math.min(...ownLimits)
    : schedMode === 'ontime' ? SCHEDULER_LIMITS.maxRunsPerDayMax
    : Math.min(SCHEDULER_LIMITS.maxRunsPerDayMax, schedulerRunsOfDay(schedTask.schedule, schedNowMs) + SCHEDULER_LIMITS.maxRunsPerDayDefault);
  return schedTask.state.runsToday.count >= limit ? { error: 'task_daily_cap', limit } : null;
}
// 这一次因为满了不跑:记一行 skipped,推进到下一次。
// 到了上限要说一声,每天一条:任务自己的记在任务上,合计的记在合计上(都随任务表落盘,重启不再说一遍)。手动那一次不算说过 ——
// 按的人当场就知道(receipt.error)。
async function schedulerSkipFullDay(schedTask, schedSnapshot, { full, mode, dueMs, startedMs, receipt }, operation) {
  const occKey = occurrenceKey(schedTask.id, dueMs), everything = full.error === 'global_daily_cap', state = schedTask.state;
  await schedulerAppendFire({
    taskId: schedTask.id, title: String(schedTask.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX),
    occurrenceKey: occKey, dueAt: new Date(dueMs).toISOString(), runId: '', executionGeneration: 0, mode,
    phase: 'reconciled', outcome: 'skipped', error: full.error,
    ...(schedSnapshot.payload.kind === 'playbook' ? { snapshot: schedSnapshot } : {}),
  });
  if (mode !== 'manual') {
    const bumped = nextFireAt(schedTask.schedule, startedMs);
    state.nextFireAt = bumped == null ? '' : new Date(bumped).toISOString();
  }
  if (mode !== 'manual') delete state.again;
  state.lastResult = 'skipped';
  state.lastMode = mode;
  if (state.queuedOccurrence && state.queuedOccurrence.dueMs === dueMs) delete state.queuedOccurrence;
  const tell = mode !== 'manual' && (everything ? schedulerRuntime.globalRuns : state.runsToday).told !== true;
  if (tell && everything) schedulerRuntime.globalRuns = { ...schedulerRuntime.globalRuns, told: true };
  else if (tell) state.runsToday = { ...state.runsToday, told: true };
  await schedulerSaveTasks(operation);
  if (tell) void schedulerNotify('onSchedulerNotice', { kind: everything ? 'day_full_all' : 'day_full', limit: full.limit, taskId: schedTask.id, title: schedTask.title,
    occurrenceKey: occKey, mode, at: new Date(startedMs).toISOString() });
  if (receipt) receipt.error = full.error;
  schedulerEmitChanged(schedTask.id, 'reconciled', 'skipped');
  return 'skipped';
}
// 任务已经记着「正在跑」,历史里却一行也没有:进程正好断在存任务与记第一行之间。时点以任务自己记着的为准 —— 修前没有模板的任务在历史里
// 显示成没有时间的一次。原定的时点还没推进过就是它;已经推进了(补跑)就用开始的那一刻。
function schedulerUnloggedRun(task, bound, now) {
  if (bound) return { occurrenceKey: bound.key, dueAt: bound.dueAt, mode: bound.mode, reconciled: false };
  const started = Date.parse(task.state.lastFiredAt), planned = Date.parse(task.state.nextFireAt);
  const dueMs = planned <= started && task.state.lastMode !== 'manual' ? planned : started;
  return { occurrenceKey: occurrenceKey(task.id, Number.isFinite(dueMs) ? dueMs : now), dueAt: Number.isFinite(dueMs) ? new Date(dueMs).toISOString() : '',
    mode: task.state.lastMode || 'ontime', reconciled: false };
}
// 收尾时先存任务、再记最后一行。进程断在两者之间,那一次在历史里会一直显示「进行中」:启动时补上最后一行,结果以任务上记着的为准
// (只有它最近的那一次说得准,更早的记「不明」)。
async function schedulerCloseOpenRuns(rows, handled) {
  const entries = [...schedulerRecoveryEntries(rows || []).values()], newest = new Map(entries.map(entry => [entry.taskId, entry.runId]));
  for (const entry of entries) {
    if (entry.reconciled || handled.has(entry.runId) || schedulerRuntime.inFlightTaskIds.has(entry.taskId)) continue;
    const task = schedulerRuntime.tasks.find(row => row.id === entry.taskId);
    const known = task && newest.get(entry.taskId) === entry.runId && SCHEDULER_OUTCOMES.includes(task.state.lastResult) ? task.state.lastResult : 'unknown';
    await schedulerAppendFire({ taskId: entry.taskId, title: String((task && task.title) || '').slice(0, SCHEDULER_TITLE_IN_FIRE_MAX), occurrenceKey: entry.occurrenceKey,
      dueAt: entry.dueAt, runId: entry.runId, executionGeneration: schedulerRuntime.attempts.get(entry.occurrenceKey) || 1, mode: entry.mode, phase: 'reconciled', outcome: known,
      ...(known === 'unknown' ? { error: 'interrupted' } : {}), ...(entry.sessionId ? { sessionId: entry.sessionId } : {}), ...(entry.snapshot ? { snapshot: entry.snapshot } : {}) });
  }
}
async function schedulerRecover(schedFireRows) {
  return schedulerTaskAdmission(async operation => {
    await schedulerFirePreflight({ cut: false });
    const now = schedulerClockNow();
    let dirty = schedulerRuntime.nextTimesUnsaved;
    const waitedFor = new Map();   // 还没开始看、用户却在等的那几次(170-10):taskId -> 哪一刻的

    // 只走「装载那一刻盘上就有的」那些任务(见 loadedFromDisk 的头注)。
    const fromDisk = schedulerRuntime.tasks.filter(task => schedulerRuntime.loadedFromDisk.has(task.id));
    // The load-time tail is only a hint. Recovery decisions use complete current
    // authenticated history for the original in-flight run identities.
    const byRun = await schedulerReadRecoveryEntries('', fromDisk.map(task => String(task.state.inFlightRunId || '')).filter(Boolean));

    // ① 崩溃残留
    for (const task of fromDisk) {
      const runId = String(task.state.inFlightRunId || '');
      if (!runId) continue;
      const bound = task.state.inFlightSnapshot && task.state.inFlightSnapshot.occurrence;
      const entry = byRun.get(runId) || schedulerUnloggedRun(task, bound, now);
      // 只登记、没派出去(账上没有 dispatched,那一行总在真正起回合 / 发提醒之前落盘):什么都还没做,通常是在等管家选线程时如意被关掉了。
      // 这一次不是「结果不明」,是「错过了」—— 收掉这条登记、退回计数,时点放回去,由下面 ② 按任务自己的补跑策略处理。
      if (entry.phase === 'registered' && !entry.reconciled && !entry.sessionId && !byRun.incomplete && !schedulerRuntime.firesTailCut) {
        await schedulerAppendFire({ taskId: task.id, title: String(task.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX), occurrenceKey: entry.occurrenceKey, dueAt: entry.dueAt, runId,
          executionGeneration: 0, mode: entry.mode, phase: 'reconciled', outcome: 'skipped', error: SCHEDULER_NOT_STARTED, ...(task.state.inFlightSnapshot ? { snapshot: task.state.inFlightSnapshot } : {}) });
        schedulerCountAttempt(schedulerRuntime.attempts, { occurrenceKey: entry.occurrenceKey, phase: 'reconciled', error: SCHEDULER_NOT_STARTED });
        schedulerRefundRun(task, schedulerDayKey(Date.parse(task.state.lastFiredAt)));
        const dueMs = Date.parse(entry.dueAt);
        if (task.target.steward === true && Number.isFinite(dueMs) && (entry.mode === 'manual' || (entry.asked && task.state.enabled))) waitedFor.set(task.id, dueMs);
        if (entry.mode !== 'manual' && Number.isFinite(dueMs)) {
          task.state.nextFireAt = entry.dueAt;
          // 模板任务补跑的是登记那一刻的那份内容。
          if (task.state.inFlightSnapshot && missedOccurrence(task, now)?.runLate) {
            const nextMs = nextFireAt(task.schedule, now);
            task.state.queuedOccurrence = { dueMs, snapshot: task.state.inFlightSnapshot };
            task.state.nextFireAt = nextMs == null ? '' : new Date(nextMs).toISOString();
          }
        }
        task.state.inFlightRunId = '';
        delete task.state.inFlightSnapshot;
        task.state.lastResult = 'skipped';
        schedulerEmitChanged(task.id, 'reconciled', 'skipped');
        dirty = true;
        continue;
      }
      const turnIdentity = await schedulerRetireSessionTurn(task.id, runId, entry);
      if (!entry.reconciled) {
        await schedulerAppendFire({
          taskId: task.id,
          title: String(task.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX),
          occurrenceKey: entry.occurrenceKey,
          dueAt: entry.dueAt,
          runId,
          executionGeneration: schedulerRuntime.attempts.get(entry.occurrenceKey) || 1,
          mode: entry.mode,
          phase: 'reconciled',
          outcome: 'unknown',
          error: 'interrupted',
          ...(turnIdentity || (entry.sessionId ? { sessionId: entry.sessionId } : {})),
          ...(task.state.inFlightSnapshot ? { snapshot: task.state.inFlightSnapshot } : {}),
        });
        void schedulerNotify('onSchedulerNotice', {
          kind: 'unknown', taskId: task.id, title: task.title,
          occurrenceKey: entry.occurrenceKey, mode: entry.mode, at: new Date(now).toISOString(),
        });
        schedulerEmitChanged(task.id, 'reconciled', 'unknown');
      }
      task.state.inFlightRunId = '';
      delete task.state.inFlightSnapshot;
      delete task.state.queuedOccurrence; schedulerDropAgain(task);   // 可能已经动过手:等着再来的那一次也不来了,由人看过再说
      task.state.lastResult = entry.reconciled && SCHEDULER_OUTCOMES.includes(entry.outcome) ? entry.outcome : 'unknown';
      // 把 nextFireAt 推过那个已经消费掉的时点。dueAt 读不出来时用「现在」兜底(仍然只往前走)。
      const consumedMs = Date.parse(entry.dueAt);
      const fromMs = Number.isFinite(consumedMs) ? Math.max(now, consumedMs) : now;
      const nextMs = nextFireAt(task.schedule, fromMs);
      task.state.nextFireAt = nextMs == null ? '' : new Date(nextMs).toISOString();
      dirty = true;
    }

    // 只是给历史补上结尾:这一刻写不进去就留到下次启动,定时任务照常开工。
    await schedulerCloseOpenRuns(schedFireRows, byRun).catch(error => logEvent({ kind: 'scheduler_history_unclosed', code: String(error?.code || '') }));

    // ② 错过的时点
    for (const task of fromDisk) {
      if (!task.state.enabled) continue;
      if (task.state.queuedOccurrence) {
        schedulerRuntime.lateQueue.push({ taskId: task.id, dueMs: task.state.queuedOccurrence.dueMs });
        continue;
      }
      let missed = missedOccurrence(task, now);
      // Retiring a retry reveals the regular occurrence that followed the original run.
      if (missed && !missed.runLate && schedulerAgainOf(task, missed.dueMs)) {
        await schedulerRecordMissedSkip(task, missed, now); dirty = true;
        missed = missedOccurrence(task, now);
      }
      if (!missed) continue;
      if (!missed.runLate) { await schedulerRecordMissedSkip(task, missed, now); dirty = true; continue; }
      if (schedulerAgainOf(task, missed.dueMs) && task.payload.kind !== 'playbook') continue; // Keep the due time on disk until registration. The first tick admits it.
      if (task.payload.kind === 'playbook') task.state.queuedOccurrence = { dueMs: missed.dueMs, snapshot: schedulerOccurrenceSnapshot(task) };
      schedulerRuntime.lateQueue.push({ taskId: task.id, dueMs: missed.dueMs });
      const nextMs = nextFireAt(task.schedule, now);
      task.state.nextFireAt = nextMs == null ? '' : new Date(nextMs).toISOString();
      dirty = true;
    }
    // 管家应过「看完告诉你」,如意就被关掉了:开了以后接着看,看完答他。这条任务反正要补跑的,由补跑的那一次答,不看两遍。
    for (const [taskId, dueMs] of waitedFor) {
      schedulerRuntime.askedFor.add(taskId);
      if (!schedulerRuntime.lateQueue.some(row => row.taskId === taskId)) schedulerRuntime.lateQueue.push({ taskId, dueMs, mode: 'manual' });
    }
    // 恢复只做一次:清掉集合,此后任何任务都只能走正常的 tick(mode:'ontime')。
    schedulerRuntime.loadedFromDisk = new Set();
    if (dirty) await schedulerSaveTasks(operation);
    schedulerRuntime.firesTailCut = false;
  });
}

// 没跑成、也什么都没做的一次,过几分钟再来。回再来的时刻,0 = 不再来;过了宽限期就不来了。
//   · 只排了这一次、它的线程却一直忙着(target_busy / queue_timeout):没有下一个时点,修前就此不跑了。每五分钟看一次;
//   · 连不上网、一个工具都还没用过:多半是电脑刚醒,网络还没起来。1、5、15 分钟后各试一次,都不行才算这一次失败。修前当天作废,三个早上之后任务自己停用。
// state.again 记着原来是几点的、为它开好的线程(再来时接着用那一条)、连不上网试过几次,以及没成的那一回合的号数 turnSeq(线程是新开的、
// 还没说过话就是 0)。号数变了就不重发,只有同一次任务的成功回执才能确认已经完成。
const SCHEDULER_NOT_REACHED = new Set(['target_busy', 'queue_timeout']), SCHEDULER_NETWORK_WAITS = [1, 5, 15];
const schedulerAgainOf = (task, dueMs) => (task.state.again && Date.parse(task.state.again.at) === dueMs ? task.state.again : null);
function schedulerTryAgain(task, { dueMs, nowMs, error, worked, target, sessionId, turnSeq }) {
  const before = schedulerAgainOf(task, dueMs) || { dueMs, tries: 0 }, planned = nextFireAt(task.schedule, nowMs), offline = error === 'network_down';
  delete task.state.again;
  const minutes = offline && !worked ? SCHEDULER_NETWORK_WAITS[before.tries] : SCHEDULER_NOT_REACHED.has(error) && planned == null ? 5 : 0;
  const at = nowMs + minutes * 60000;
  if (!minutes || at >= planned && planned != null || at - before.dueMs > task.policy.graceMinutes * 60000) return 0;
  const same = JSON.stringify(target) === JSON.stringify(task.target);
  const own = same && sessionId && sessionId !== task.target.sessionId, seen = !same ? null : offline ? turnSeq : before.turnSeq ?? (own && turnSeq === 0 ? 0 : null);
  task.state.again = { at: new Date(at).toISOString(), dueMs: before.dueMs, tries: before.tries + (offline ? 1 : 0), ...(own ? { sessionId } : {}), ...(Number.isSafeInteger(seen) ? { turnSeq: seen } : {}) };
  return at;
}
// 再来的那一次:有人接着做了(SCHEDULER_CARRIED_ON),那条线程这一刻读不出来(当它忙着,别另开一条再做一遍),还是可以跑('')。
async function schedulerCarriedOn(before, sessionId, taskId) {
  if (!before || !sessionId || !Number.isSafeInteger(before.turnSeq)) return '';
  if (activeChildren.has(sessionId) || turnSettlers.has(sessionId)) return 'thread_changed';
  const head = await loadSession(sessionId, 0, 0, SESSION_LOAD_OMIT_PROVIDER);
  if (!head) return await fsp.stat(sessionPath(sessionId)).then(() => 'target_busy', () => '');
  if (head.wakeHeldAt && head.wakeHeldAt === head.turnSeq) return 'stopped';
  if ((Number(head.turnSeq) || 0) === before.turnSeq) return '';
  const last = head.stewardLastTurn;
  return last?.ok && last.seq === head.turnSeq && last.scheduler?.taskId === taskId && last.scheduler.occurrenceKey === occurrenceKey(taskId, before.dueMs) ? SCHEDULER_CARRIED_ON : 'thread_changed';
}
// 起跑前的最后一眼:这一次为什么不跑('' = 跑)。用户撤了它;有人接着做了;170-6:任务排好以后,用户说过先别动这条线程 —— 清单这一刻读不出来
// 会抛:这一次记失败,不当成「可以动」。
async function schedulerWithheld({ config, task, before, pinned, occurrenceKey, mode }) {
  if (!schedulerEnabled(config) || !schedulerRuntime.tasks.includes(task) || (mode !== 'manual' && !task.state.enabled)) return SCHEDULER_WITHDRAWN;
  if (before && schedulerClockNow() > before.dueMs + task.policy.graceMinutes * 60000) return 'grace_expired';
  const taken = await schedulerCarriedOn(before, before && before.sessionId || pinned, task.id);
  if (taken || !pinned || mode === 'manual' || !await SchedulerHooks.threadHeld?.({ sessionId: pinned, task, occurrenceKey, mode })) return taken;
  return task.schedule.kind === 'once' ? 'agreed_hold_once' : 'agreed_hold';
}
// 等着再来的那一次作废(用户手动跑成了,或改了计划):还排着队的一起拿掉。
function schedulerDropAgain(task) {
  const at = Date.parse(task.state.again?.at);
  delete task.state.again;
  if (!Number.isFinite(at)) return;
  schedulerRuntime.lateQueue = schedulerRuntime.lateQueue.filter(row => row.taskId !== task.id || row.mode === 'manual' || row.dueMs !== at);
  if (task.state.queuedOccurrence?.dueMs === at) delete task.state.queuedOccurrence;
}
// 用户等不及,手动跑成了(或者可能已经动过手):等着再来的那一次不来了,回到计划上。什么都没做成的不算 —— 它在同一条线程里又添了一个没成的回合,那不是有人接着做了。
function schedulerDoneByHand(task, { outcome, worked, sessionId, turnSeq }) {
  const again = task.state.again, nothing = !worked && ['failed', 'skipped'].includes(outcome);
  if (again && nothing && again.turnSeq + 1 === turnSeq && (again.sessionId || task.target.sessionId) === sessionId) again.turnSeq = turnSeq;
  if (again && !nothing) schedulerDropAgain(task);
  return !!again && !nothing;
}
// 暂停的任务重新打开,下一次是什么时候(PATCH 与管家的 resume 共用)。暂停期间过去的时点不补;只有暂停时正等着再来的那一次接着等,过了点就是现在,
// 出了宽限期才作废 —— 修前「只有这一次」的任务一暂停就永远不跑了,也没有人说。
function schedulerResumedAt(task, now) {
  const again = task.state.again, planned = nextFireAt(task.schedule, now);
  schedulerDropAgain(task);
  if (!again || now - again.dueMs > task.policy.graceMinutes * 60000) return planned == null ? '' : new Date(planned).toISOString();
  const at = Math.max(now, Date.parse(again.at));
  if (planned != null && planned <= at) return new Date(planned).toISOString();
  task.state.again = { ...again, at: new Date(at).toISOString() };
  return task.state.again.at;
}
function schedulerPendingRetry(task) {
  const state = task?.state, again = state?.enabled && state.again;
  return again && (again.at === state.nextFireAt || Date.parse(again.at) === state.queuedOccurrence?.dueMs)
    && schedulerClockNow() - again.dueMs <= task.policy.graceMinutes * 60000 ? again : null;
}
// 契约见 06j。那一次可能正在收尾(刚跑完就有人来问):等它记好再答。
async function schedulerTriesAgain(head) {
  const last = head?.stewardLastTurn, receipt = sessionSchedulerTurnReceipt(last?.scheduler), seq = Number(head?.turnSeq) || 0;
  if (!receipt || last.ok === true || Number(last.seq) !== seq || !schedulerEnabled(await readConfig())) return false;
  await schedulerLoad().catch(() => {});   // 刚启动:任务表可能还没装;读不出来就照手上有的答
  const task = schedulerRuntime.tasks.find(row => row.id === receipt.taskId);
  for (let i = 0; i < 100 && task?.state.inFlightRunId === receipt.runId; i++) await new Promise(resolve => setTimeout(resolve, 50));
  const again = head.wakeHeldAt !== seq && schedulerPendingRetry(task);
  return !!again && again.turnSeq === seq && (again.sessionId || task.target.sessionId) === head.id;
}
SchedulerHooks.triesAgain = schedulerTriesAgain;

// 存着的下一次不在计划上,以计划为准:时钟错过一阵(快了一年再拨回来,任务就一年不跑),或者带着电脑换了时区。
// 不动的有两种:过几分钟再来的那一次(state.again);计划上的那一刻已经跑过了(时钟只是往回拨了一点),不跑第二遍。
function schedulerRealign(now, tasks = schedulerRuntime.tasks) {
  const zone = schedulerLocalZone(), previous = schedulerRuntime.localZone;
  for (const task of tasks) {
    const stored = Date.parse(task.state.nextFireAt);
    if (!task.state.enabled || !Number.isFinite(stored) || task.state.again?.at === task.state.nextFireAt || schedulerTaskBusy(task) || task.state.queuedOccurrence) continue;
    const local = task.schedule.tz === 'local';
    let planned = null;
    // Recover the pending wall minute, including its date when the zone change crosses midnight.
    if (local && previous && previous !== zone) try {
      const p = schedulerZoneParts(stored, previous), due = schedulerLocalMs(p.year, p.month - 1, p.day, p.hour, p.minute);
      if (nextFireAt(task.schedule, due - 1) === due) planned = due;
    } catch { /* unavailable zone */ }
    if (planned == null) {
      if (stored <= now) continue;
      planned = nextFireAt(task.schedule, now);
      if (local && task.schedule.at && planned !== stored) {
        const due = nextFireAt(task.schedule, new Date(stored).setHours(0, 0, 0, 0) - 1);
        if (due != null && due <= now && schedulerDayKey(due) === schedulerDayKey(stored)) planned = due;
      }
    }
    if (planned === stored || planned == null) continue;
    if (schedulerRuntime.attempts.has(occurrenceKey(task.id, planned))) {
      if (planned > now) continue;
      planned = nextFireAt(task.schedule, now);
    }
    task.state.nextFireAt = planned == null ? '' : new Date(planned).toISOString(); schedulerRuntime.nextTimesUnsaved = true;
  }
  schedulerRuntime.localZone = zone;
}

// ── 触发四段(§3.2)────────────────────────────────────────────────────────
// 权限档:【天花板 = 全局档,永不含 bypass】。任务没给(''),或给的档不在
// PERMISSION_MODES 白名单里,或给的是 bypass —— 一律回落全局默认档;给了就与全局档取更紧的那个。这一句是 06j 那半条校验
// (「不是 bypass 的非空字符串就留着」)的另一半:只有这里读得到 config。
// 安全修复(审计 D):修前「天花板」只挡了 bypass —— 任务档比全局档【宽】时照样生效(全局 plan、任务 auto
// → 定时回合按 auto 跑),全局是 bypass 而任务没给档时也原样拿到 bypass(与「永不含 bypass」相悖)。
// 现在按 06i 的全序(plan < default < acceptEdits < auto < bypass)取 min(任务档 || 全局档, 全局档),
// 结果若仍是 bypass(只可能来自全局档)一律落到 default。全局档本身不认识 → 按 default 算(fail-closed)。
function schedulerPermissionModeFor(schedTask, schedConfig, schedLiveTask = schedTask) {
  if (!schedLiveTask) throw Object.assign(new Error('scheduler authority revoked: task removed'), { code: 'SCHEDULER_AUTHORITY_REVOKED' });
  const wanted0 = String((schedTask && schedTask.autonomy && schedTask.autonomy.permissionMode) || '');
  const liveWanted0 = String((schedLiveTask.autonomy && schedLiveTask.autonomy.permissionMode) || '');
  const globalRaw = String((schedConfig && schedConfig.permissionMode) || 'default');
  const globalMode = stewardPermissionRank(globalRaw) >= 0 ? globalRaw : 'default';
  const wanted = (wanted0 && wanted0 !== 'bypass' && wanted0 !== 'bypassPermissions' && PERMISSION_MODES.includes(wanted0)) ? wanted0 : globalMode;
  const liveWanted = (liveWanted0 && liveWanted0 !== 'bypass' && liveWanted0 !== 'bypassPermissions' && PERMISSION_MODES.includes(liveWanted0)) ? liveWanted0 : globalMode;
  const narrowest = [wanted, liveWanted, globalMode].reduce((left, right) => stewardPermissionRank(left) <= stewardPermissionRank(right) ? left : right);
  return (narrowest === 'bypass' || narrowest === 'bypassPermissions') ? 'default' : narrowest;
}

// Content stays immutable. Authority remains live and can only retire this
// execution, never replace its message or manufacture a new occurrence.
function schedulerExecutionAuthority(snapshot, liveTask, runId, mode, sessionId) {
  let ceiling = '', currentConfig = null, revoked = false;
  const initiallyPaused = liveTask.state.enabled === false;
  const failure = () => Object.assign(new Error('scheduler authority revoked; review this run before starting a new occurrence'), { code: 'SCHEDULER_AUTHORITY_REVOKED' });
  const revoke = () => {
    revoked = true;
    const owner = turnSettlers.get(sessionId);
    if (owner && owner.source === 'scheduler' && owner.requestMeta && owner.requestMeta.runId === runId) owner.cancel('scheduler_authority_revoked');
  };
  const assertCurrent = () => {
    const current = schedulerRuntime.tasks.find(row => row.id === snapshot.id);
    if (revoked || current !== liveTask || current.state.inFlightRunId !== runId
        || (current.state.enabled === false && (mode !== 'manual' || !initiallyPaused))) {
      revoke(); throw failure();
    }
    if (currentConfig) {
      const currentMode = schedulerPermissionModeFor(snapshot, currentConfig, current);
      if (ceiling && stewardPermissionRank(currentMode) < stewardPermissionRank(ceiling)) { revoke(); throw failure(); }
      return currentMode;
    }
    return '';
  };
  const unsubscribe = RUYI_EVENTS.subscribe((name, payload) => {
    if (name === 'config.written' && payload && typeof payload.permissionMode === 'string') currentConfig = { permissionMode: payload.permissionMode };
    else if (name !== 'schedule.changed' || !payload || payload.taskId !== snapshot.id) return;
    try { assertCurrent(); } catch { /* the original owner cancellation retires pending decisions */ }
  });
  return {
    assertCurrent,
    async revalidate() {
      currentConfig = await readConfig();
      await schedulerLoad(); // same task owner / key authority as dispatch admission
      const currentMode = assertCurrent();
      if (!ceiling) ceiling = currentMode;
      return ceiling;
    },
    dispose: () => { if (typeof unsubscribe === 'function') unsubscribe(); },
  };
}

// 一次触发。mode ∈ ontime|late|manual。返回本次的 outcome(e2e 与 run-now 都读它)。
function schedulerTurnOutcome(result, options = {}) {
  const inner = result?.result && typeof result.result === 'object' ? result.result : null;
  const neverRan = !inner && !!result?.stopped;
  const turnOk = inner ? inner.ok === true : !!(result?.ok && !neverRan);
  let outcome, error = String(options.error || ''), mayHaveExecuted = false;
  if (options.queueTimedOut) { outcome = 'skipped'; error = 'queue_timeout'; }
  // 13by:跑到一半被人按停止键停下。人自己要它停的,不算失败、不计连败;做到哪里了,要人看过才知道。已经好好收尾、只是还在存盘的那一回合不算被停下。
  else if (options.stoppedByKey && (!turnOk || turnResultStopped(inner))) { outcome = 'needs_you'; error = 'desktop_stopped'; }
  else if (options.timedOut) { outcome = 'failed'; error = error || 'timeout'; }
  else if (!result || !turnOk) { outcome = 'failed'; error = error || (neverRan ? 'stopped' : String(inner?.errorClass || 'turn_failed')); }
  else if (options.permissionDenied > 0) { outcome = 'needs_you'; error = 'permission_denied'; }
  // 13by:停止键还按着、或人自己接过了鼠标,回合被挡在桌面外面。活没做成,要等人点「让它继续」——不是成功。可能已经执行过的仍按下面那一支说。
  else if (options.desktopRefused && !(inner?.incompleteReason && inner.effectsApplied === true)) { outcome = 'needs_you'; error = options.desktopRefused; }
  // 已正常收到服务商响应，但没有完整答复(09 providerTurnIncompleteReason:空回复 / 截断 / 拦截 / 死循环护栏 / 工具调用上限)。
  // 任务记录和会话收尾共用此判据，不能静默报成功。此前已经成功执行过有副作用的操作(09 result.effectsApplied)时不是
  // 「什么都没做成」:记 needs_you —— 不计入连败熔断(收尾段只给 failed 记连败),错误码(06j SCHEDULER_MAY_HAVE_EXECUTED
  // 前缀)写明操作可能已经生效,管家也不会替它自动「继续」(13p stewardSelfServePlan),由用户核对线程后再决定要不要重跑;
  // 原样重跑会把已经发出去的东西再发一遍。没有副作用的照旧 failed。
  else if (inner?.incompleteReason) {
    const reason = String(inner.incompleteReason);
    mayHaveExecuted = inner.effectsApplied === true;
    if (mayHaveExecuted) { outcome = 'needs_you'; error = SCHEDULER_MAY_HAVE_EXECUTED + reason; }
    else { outcome = 'failed'; error = reason; }
  }
  else outcome = 'succeeded';
  return { outcome, error, patch: {
    seq: Math.max(0, Number(result?.turnSeq) || 0), ok: outcome === 'succeeded',
    aborted: inner ? turnResultStopped(inner) : !!result?.stopped,
    // 要用户来看的两种原因(操作可能已经执行、等你批准)优先于回合自带的 errorClass(死循环护栏停下的回合自带 tool_loop):管家读这一格判断要不要
    // 自己接着做(13p stewardSelfServePlan)。修前「等你批准」会被 tool_loop 盖掉:已经发过信、又被拒了一步的回合,管家可能替它再做一遍。
    errorClass: String((outcome === 'needs_you' && error) || inner?.errorClass || (options.timedOut ? 'timeout' : error)), at: nowIso(),
    ...(options.quiet && outcome === 'succeeded' ? { quiet: true } : {}),
  } };
}

function schedulerUsageTokens(evt) {
  const u = evt && evt.type === 'usage' && evt.usage;
  return u ? (Number(u.input_tokens) || 0) + (Number(u.output_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0) : 0;
}
// 170-10:由管家自己看一眼的任务。等管家有空、叫醒它一次,都在 13t schedulerStewardLook;这里只记账。
// 账上最后一行说的是「这一刻程序没了,算不算开始过」:真正叫醒之前记 dispatched;那一次没成、又什么都没做,记回 registered。于是等管家有空、
// 等模型连上的时候程序关了,下次启动认得出「还没开始」,照补跑策略再来(schedulerRecover ①)。动过手的留着 dispatched:那是「结果不明」,不重做。
// 等着的时候用户来要了(askedFor 只在内存里),也记一笔 asked:启动后还知道有人在等。手动的那一次看 mode 就知道。
async function schedulerRunLook(task, live, fireBase) {
  let phase = 'registered', costTokens = 0;
  const mark = async (next, more = {}) => { if (phase !== next) { await schedulerAppendFire({ ...fireBase, phase: next, ...more }); phase = next; } };
  const looked = SchedulerHooks.stewardLook({
    task, live, occurrenceKey: fireBase.occurrenceKey, mode: fireBase.mode,
    onEvent: evt => { costTokens += schedulerUsageTokens(evt); },
    starting: async () => {
      await mark('dispatched');
      schedulerEmitChanged(task.id, 'dispatched', '');
      schedulerMaybeCrash('after-dispatch');
    },
    undone: () => mark('registered', { again: true }).catch(() => {}),         // 这一行写不进去,就还是「结果不明」
    wanted: () => schedulerAppendFire({ ...fireBase, phase, again: true, asked: true }).catch(() => {}),
  });
  const { outcome, error } = await looked.finally(() => schedulerRuntime.askedFor.delete(task.id));   // 有人等的那一次有结果了,下一次又是巡检
  return { outcome, error, costTokens, refundDailyCounts: outcome === 'skipped' };   // 没跑的不占今天的次数
}

// receipt(可选):收尾时把这一次的错误码 / 原因写进 receipt.error(与 fires 行的 error 同一个值)。只有「立即运行」用它
// (schedulerRunNow → 管家 steward_schedule_run_now 要把原因带给模型:needs_you 既可能是等你批准,也可能是操作可能已经执行)。
async function schedulerFireOnce(schedTask, schedMode, schedDueMs, fromRecoveryQueue = false, receipt = null) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('scheduler-fire')) return WorkDataMaintenanceHooks.run('scheduler-fire', () => schedulerFireOnce(...arguments));
  const task = schedTask;
  const startedMs = schedulerClockNow();
  const day = schedulerDayKey(startedMs);
  const occKey = occurrenceKey(task.id, schedDueMs);
  const dueAt = new Date(schedDueMs).toISOString();
  let runId = '', fireBase = null;
  let executionTask = null;
  let outcome = 'succeeded';
  let error = '';
  let sessionId = '';
  let costTokens = 0;
  let refundDailyCounts = false, worked = false, ran = false, stopped = false, turnSeq = 0;   // worked:用过工具,可能已经动过手;ran:真的跑成了一个回合;turnSeq:这一次是线程的第几回合(没跑成回合就是线程原来的号数)
  let targetBusy = false, noModel = false;   // 8a:目标线程正被别处的回合占着(SESSION_TURN_BUSY_ELSEWHERE),见下;noModel:那条线程没有模型能答(13bw)
  let targetBusySource = '';   // 占着它的回合是谁发起的(runSessionTurn 的 source:'http' / 'steward' / 'scheduler' / 'agent_wake')
  try {
    const skipped = await schedulerTaskAdmission(async operation => {
      if (!schedulerRuntime.tasks.includes(task)) throw schedulerStorageFailure('task_changed');
      // Tick selections can wait behind a pause or calendar edit. Recovery has
      // already advanced nextFireAt, so only its queued occurrence can use an old due.
      const queued = task.state.queuedOccurrence;
      const recoveredDue = schedMode === 'late' && (queued?.dueMs === schedDueMs
        || (fromRecoveryQueue && task.payload.kind !== 'playbook'));
      if (schedMode !== 'manual' && (!task.state.enabled
        || (!recoveredDue && Date.parse(task.state.nextFireAt) !== schedDueMs))) return 'skipped';
      if (schedMode === 'late' && !recoveredDue && !missedOccurrence(task, schedulerClockNow())?.runLate) return 'skipped';
      executionTask = queued && queued.dueMs === schedDueMs ? JSON.parse(JSON.stringify(queued.snapshot)) : schedulerOccurrenceSnapshot(task);
      if (executionTask.payload.kind === 'playbook' && schedulerRuntime.attempts.has(occKey)) return 'skipped';
      executionTask.occurrence = { key: occKey, dueAt, mode: schedMode };
      await schedulerFirePreflight();
      if (schedulerRuntime.globalRuns.date !== day) schedulerRuntime.globalRuns = { date: day, count: 0 };
      if (!task.state.runsToday || task.state.runsToday.date !== day) task.state.runsToday = { date: day, count: 0 };

      // ── 上限(29 号文 §4)。撞上限不是失败,是【这一次不跑】:记一行 skipped 并推进下一次。
      const dayFull = schedulerDayFull(task, executionTask, schedMode, startedMs);
      if (dayFull) return schedulerSkipFullDay(task, executionTask, { full: dayFull, mode: schedMode, dueMs: schedDueMs, startedMs, receipt }, operation);

      runId = makeId('srun');
      const attempts = (schedulerRuntime.attempts.get(occKey) || 0) + 1;
      fireBase = {
        taskId: task.id,
        title: String(task.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX),
        occurrenceKey: occKey,
        dueAt,
        runId,
        executionGeneration: attempts,
        mode: schedMode,
        ...(executionTask.payload.kind === 'playbook' ? { snapshot: executionTask } : {}),
      };

      // ── ① 登记(原子写 inFlightRunId + lastFiredAt,再落一行 registered)────────────────────
      task.state.inFlightRunId = runId;
      if (executionTask.payload.kind === 'playbook') task.state.inFlightSnapshot = executionTask;
      if (queued && queued.dueMs === schedDueMs) delete task.state.queuedOccurrence;
      task.state.lastFiredAt = new Date(startedMs).toISOString();
      task.state.lastMode = schedMode;
      task.state.runsToday = { ...task.state.runsToday, count: task.state.runsToday.count + 1 };
      schedulerRuntime.globalRuns = { ...schedulerRuntime.globalRuns, count: schedulerRuntime.globalRuns.count + 1 };

      await schedulerSaveTasks(operation);
      schedulerRuntime.attempts.set(occKey, fireBase.executionGeneration);
      await schedulerAppendFire({ ...fireBase, phase: 'registered' });
      schedulerRuntime.firedTotal += 1;
      schedulerEmitChanged(task.id, 'registered', '');
      schedulerMaybeCrash('after-register');
      return '';
    }, 4096);
    if (skipped) return skipped;

    // ── ② 派单 ────────────────────────────────────────────────────────────────
    {
    const task = executionTask; // immutable content; the outer task owns live state
    let config = await readConfig();
    let withdrawn = '';

    if (task.payload.kind === 'reminder') {
      // reminder 【不调模型】(29 号文 §5:永远安全)。出箱那一头是 M2 的活,这里只敲回调口。
      await schedulerTaskAdmission(async () => {
        await schedulerFirePreflight();
        await schedulerAppendFire({ ...fireBase, phase: 'dispatched' });
        schedulerEmitChanged(task.id, 'dispatched', '');
        schedulerMaybeCrash('after-dispatch');
        schedulerMaybeCrash('mid-run');
        await schedulerNotify('onReminderDue', {
          taskId: task.id, title: task.title, text: task.payload.text,
          occurrenceKey: occKey, dueAt, firedAt: new Date(startedMs).toISOString(), mode: schedMode,
          ...(task.payload.sourceRef ? { sourceRef: task.payload.sourceRef } : {}),
        });
      });
    } else if (task.target.steward === true) {
      ({ outcome, error, costTokens, refundDailyCounts } = await schedulerRunLook(task, schedTask, fireBase));
    } else {
      const pinned = task.target.mode === 'existing-session' && task.target.sessionId, before = schedMode === 'manual' ? null : schedulerAgainOf(schedTask, schedDueMs), again = before && before.sessionId;
      const route = pinned ? null : again ? { sessionId: again } : task.target.fresh === true ? null : (receipt && receipt.route) || (schedMode === 'manual' ? null
        : await schedulerNotify('chooseDispatch', { task, live: schedTask, config, occurrenceKey: occKey }));
      const session = await schedulerTaskAdmission(async operation => {
        await schedulerFirePreflight();
        // 等管家答话最长三分钟:这一会儿里用户暂停、删掉了它,关了调度器,或收紧了默认权限,都以此刻为准。
        config = await readConfig();
        withdrawn = await schedulerWithheld({ config, task: schedTask, before, pinned, occurrenceKey: occKey, mode: schedMode });
        if (withdrawn) return null;
        let session = null;
        // 管家选了一条已有线程:等它答话这一会儿线程又忙起来、没了,或用户说了先别动它,就照常新开一条。再来的那一次不另开:忙就是忙(target_busy)。
        if (route && route.sessionId && (again || !activeChildren.has(route.sessionId) && !turnSettlers.has(route.sessionId)) && !(schedMode !== 'manual' && await StewardHooks.holdReason?.(route.sessionId))) {
          session = await loadSession(route.sessionId).catch(() => null);
          if (session && (session.kind === 'steward' || session.id === STEWARD_SESSION_ID)) session = null;
          // 管家读过外部内容才写的补充:标记跟着进这条线程(下面起回合时会重新装载它)。
          if (session && route.taintedBy) await mutateSession(session.id, fresh => fresh.stewardTaint ? { abort: true } : void (fresh.stewardTaint = route.taintedBy), { writer: 'scheduler_taint' });
        }
        if (task.target.mode === 'existing-session' && task.target.sessionId) {
          session = await loadSession(task.target.sessionId).catch(() => null);
          // 第二轮工具走查(F15):指名的既有线程不存在(被删了 / 一开始就填错),或者就是管家自己的会话时,修前会落到下面
          // 「没有会话就新开一条」的分支 —— 悄悄开新线程、照样记 succeeded,用户以为它一直在原线程里接着做。
          // 目标是用户明确指的那一条,找不到就是这一次失败(进 failed / 连败计数,三次熔断停用,用户能看见),不替他改目标。
          if (!session || session.kind === 'steward' || session.id === STEWARD_SESSION_ID) {
            throw new Error(`target_session_not_found: ${String(task.target.sessionId).slice(0, 64)}`);
          }
        }
        if (!session) {
          // 与你自己、与管家开线程是同一个入口(02 openThread);谁开的只决定那张表里的几格。
          const workdirBefore = String(task.workdir || '');
          const shape = async session => {
            // 127 波 2-ter(45 号文 §2-quinquies):档位(S-a)与这条任务自己固定的工作文件夹(S-b)。
            // 下面起回合传的 cwd 正是这里换过的 session.cwd,所以仲裁器的写锁键跟着变
            // (修前所有定时线程都在 defaultWorkspace 上,互相抢、也跟手工线程抢同一把 cwd-write 锁)。
            // 实现住 13t(SchedulerHooks.prepareThread,契约见 06j):它要 13k 的派生原语与管家的 applyThreadTier,
            // 本文件直调 13k 会是一条把 13k 拉进环的新边。没填 = 两件都不做,与修前逐字节同路;填充方两件各自
            // 兜住自己的异常,哪件出错哪件回落(档位跟随全局 / 文件夹回落 defaultWorkspace)。
            const shaped = route && route.tier ? { ...task, target: { ...task.target, tier: route.tier } } : task;
            const prepared = await schedulerNotify('prepareThread', { session, task: shaped, config });
            if (shaped !== task && shaped.workdir) task.workdir = shaped.workdir;
            if (route && route.skills && route.skills.length) session.skills = route.skills;
            if (route && route.taintedBy) session.stewardTaint = route.taintedBy;
            // 派生不成(表满 / 根不可用 / 撞名试满 / 写配置失败)不让触发失败:线程照旧落在 defaultWorkspace,
            // 但留一条日志 —— 否则用户只会看到「又在等锁」而无从知道是表满了。
            if (prepared && prepared.workdir === 'fallback') {
              try {
                logEvent({ kind: 'scheduler_workdir_fallback', taskId: task.id, sessionId: session.id, reason: String(prepared.fallbackReason || '') });
              } catch { /* 观测不反噬触发 */ }
            }
          };
          session = await openThread({ by: 'schedule', title: String(task.title).slice(0, SCHEDULER_TITLE_IN_FIRE_MAX), kind: 'mission', titleSource: 'steward', shape });
          // 首次派生(或原文件夹不在表里、重新派生)出了新路径:立刻写回任务表,不等回合收尾 ——
          // 回合可能跑半个小时,期间进程没了的话下一次会再派生一个 `-2` 目录、再占一行候选表。
          if (String(task.workdir || '') !== workdirBefore) {
            schedTask.workdir = task.workdir;
            await schedulerSaveTasks(operation);
          }
        }
        return session;
      }, 65536);
      if (withdrawn) { outcome = 'skipped'; error = withdrawn; refundDailyCounts = true; if ([SCHEDULER_CARRIED_ON, 'thread_changed', 'stopped', 'target_busy'].includes(withdrawn)) sessionId = again || pinned; }
      else {
      sessionId = session.id; if (receipt) receipt.sessionId = sessionId;
      // 沿用的安排不刷新时间:满一天就再问一次管家,不会一直往同一条线程里塞。手动那一次怎么跑,不影响之后的自动触发。
      if (route && !again && schedMode !== 'manual') schedTask.state.lastRoute = { sessionId: session.id === route.sessionId ? session.id : '', at: (route.reused && schedTask.state.lastRoute?.at) || new Date(startedMs).toISOString() };
      await schedulerLoad();
      await schedulerAppendFire({ ...fireBase, phase: 'dispatched', sessionId });
      schedulerEmitChanged(task.id, 'dispatched', '');
      schedulerMaybeCrash('after-dispatch');
      await schedulerAppendFire({ ...fireBase, phase: 'running', sessionId });
      schedulerMaybeCrash('mid-run');

      // 无人值守的 ask:只把「等多久」换掉(见 07-autonomy 的 schedulerAskWaitSessions);
      // 成对写/清 —— finally 里删,否则一条被换过窗口的会话会把这个值带到后面的手动回合上。
      await schedulerLoad(); // recheck after fire-log I/O, before starting the actual turn
      const askWaitMs = schedulerAskWaitMs(config);
      schedulerAskWaitSessions.set(sessionId, askWaitMs);
      let permissionDenied = 0;
      let meaningfulChange = false;
      // 超时只计回合真正在干活的时间,【不含】卡在「等你批准」上的那一段。无人值守的批准窗口(schedulerAskWaitMinutes,
      // 缺省 30 分)与回合超时(timeoutMinutes,缺省 30 分,从回合开始算)同量级:修前回合头一个动作就是要批准的话,
      // 超时计时器与批准窗口同刻到期,超时那一支又排在 permissionDenied 之前判 —— needs_you 实际走不到,
      // 一条「只是没人来批」的任务被记成 failed/timeout,三次就熔断停用。现在待批的区间不记进超时的账:
      // 下面的计时器在到点时扣掉它再看还剩多少(到点时还有未决审批,当下那一段也按已等的时间扣)。
      // 只靠事件配对记账:requestNativePermission / CLI 桥都【无论怎么收场】(批准、拒绝、到时、停止)发 permission_decision。
      // 单段待批最多只扣 askCapMs(批准窗口 + 存档暂停的 TTL + 余量):万一哪条路径漏发了 decision,超时也不会被无限推迟。
      const turnTimeoutMs = schedulerTurnTimeoutMs(task);
      const askCapMs = askWaitMs + Math.max(60000, Number(config.autonomyPauseTtlMs) || 2700000) + 60000;
      const pendingAsks = new Set();
      let askClosedMs = 0;     // 已经结束的待批区间累计(每段按 askCapMs 封顶)
      let askOpenSince = 0;    // 当前这一段待批(可能有几条并发审批)从何时起,0 = 此刻没有未决审批
      const askSpentMs = () => askClosedMs + (askOpenSince ? Math.min(Date.now() - askOpenSince, askCapMs) : 0);
      const onEvent = evt => {
        if (!evt || typeof evt !== 'object') return;
        if (evt.type === 'turn_summary' && ((evt.filesChanged || []).length || (evt.artifacts || []).length || (evt.works || []).length)) meaningfulChange = true;
        if (evt.type === 'permission_request' && evt.requestId) {
          if (!pendingAsks.size) askOpenSince = Date.now();
          pendingAsks.add(String(evt.requestId));
        }
        if (evt.type === 'permission_decision' && evt.requestId && pendingAsks.delete(String(evt.requestId)) && !pendingAsks.size) {
          askClosedMs += Math.min(Date.now() - askOpenSince, askCapMs);
          askOpenSince = 0;
        }
        if (evt.type === 'permission_decision' && evt.behavior !== 'allow') permissionDenied += 1;
        if (evt.type === 'tool_use') worked = true;
        costTokens += schedulerUsageTokens(evt);
      };
      let timedOut = false;        // 真的因超时叫停了一个【活回合】
      let queueTimedOut = false, desktopRefused = '', stoppedByKey = false;   // 回合在 13n 仲裁器里排队排过了超时、还没起跑就被撤出队列;回合被挡在桌面外面的原因、是不是停止键停下的(13by)
      // 127 波 2-ter 登记的已知债(C18 code-review finding)的前一半早已修:回合在仲裁器里等锁/等并发位、
      // 或本身跑得慢时,下面这个 await 一直挂着只挡【这一条任务自己】—— 不再借道 schedulerRuntime.ticking
      // 把整个调度器一起拖住(见 schedulerDispatchFire / schedulerTick 头注:tick 不再 await 单条任务的
      // schedulerFireOnce)。后一半是超时计时器:stopSession 只认活回合(activeChildren),这条任务若此刻还【排队中】
      // (在 13n 仲裁器里等并发位 / 同工作文件夹写锁,没真的起回合),它拿不到活回合、什么都没停 —— 修前计时器是
      // 一次性的、照样先把 timedOut 置上:回合排到了照常跑完,记账却是 failed/timeout,与实际不符,还计入连败熔断。
      // 现在到点时:① 有活回合 → 停它(timedOut);② 没有活回合但排着队 → 经 StewardHooks.cancelQueuedTurn 把它撤出队列
      // (与 POST /api/stop 同一条路),按「这一次没跑成」记账(queueTimedOut,见下);③ 两样都没有 = 回合还在起跑前
      // (装载会话 / 引擎还没登记中止器)或刚好收尾 —— 不判超时,稍后再看,而不是留一个永远不会再触发的计时器。
      const turnStartedMs = Date.now();
      let timer = null;
      let executionFinished = false;
      const armTimeout = delayMs => {
        timer = setTimeout(onTimeout, Math.max(1, Math.round(delayMs)));
        if (timer && typeof timer.unref === 'function') timer.unref();
      };
      const onTimeout = () => {
        timer = null;
        if (executionFinished) return;
        const leftMs = turnTimeoutMs - (Date.now() - turnStartedMs - askSpentMs());
        if (leftMs > 50) { armTimeout(leftMs); return; }   // 扣掉等批准的时间,还没到
        let stopped = false;
        try { stopped = stopSession(sessionId, 'scheduler_timeout') === true; } catch { /* 会话已经收尾 */ }
        if (stopped) { timedOut = true; return; }
        let cancelled = false;
        try { cancelled = typeof StewardHooks.cancelQueuedTurn === 'function' && StewardHooks.cancelQueuedTurn(sessionId) === true; } catch { /* 仲裁器不在 = 没有排队这回事 */ }
        if (cancelled) { queueTimedOut = true; return; }
        armTimeout(1000);
      };
      armTimeout(turnTimeoutMs);
      let result = null;
      const authority = task.payload.kind === 'playbook' ? schedulerExecutionAuthority(task, schedTask, runId, schedMode, sessionId) : null;
      // 管家挑的、或管家排任务时指定的已有线程有它自己的档位:取更紧的那个,任务不能把用户收紧过的线程放宽。用户自己排的任务照旧按任务的来。
      const within = mode => {
        const byRoute = route && session.id === route.sessionId, bySteward = schedTask.createdBy === 'steward' && task.target.mode === 'existing-session';
        if (!byRoute && !bySteward) return mode;
        const own = resolvePermissionMode({ session, config });
        return stewardPermissionRank(own) >= 0 && stewardPermissionRank(own) < stewardPermissionRank(mode) ? own : mode;
      };
      try {
        result = await runSessionTurn({
          sessionId,
          // The mark lets a saved copy tell the steward's note from the task. It is no `origin`: the row counts as before.
          ...(route && route.note && task.payload.kind !== 'playbook' ? { message: stewardComposeRelay(task.payload.text, route.note), messageMeta: { stewardNote: true } } : { message: task.payload.text }),
          cwd: session.cwd,
          permissionMode: within(authority ? await authority.revalidate() : schedulerPermissionModeFor(task, config, schedTask)),
          ...(authority ? { executionAuthority: authority } : {}),
          ...(before ? { retryExpired: () => schedulerClockNow() > before.dueMs + schedTask.policy.graceMinutes * 60000 && (withdrawn = 'grace_expired') } : {}),
          source: 'scheduler', ...(before && Number.isSafeInteger(before.turnSeq) && session.id === (again || pinned) ? { expectedTurnSeq: before.turnSeq } : {}),   // 看过之后、起跑之前又有人接着做了:也不跑
          schedulerOutcome: turn => {
            executionFinished = true; desktopRefused = turn.desktopRefused || ''; stoppedByKey = turn.stoppedByKey === true;
            if (timer) { clearTimeout(timer); timer = null; }
            if (queueTimedOut) return null;
            return { ...schedulerTurnOutcome(turn, {
              timedOut, permissionDenied, desktopRefused, stoppedByKey, quiet: task.payload.kind === 'playbook' && !meaningfulChange,
            }).patch, scheduler: { taskId: task.id, runId, occurrenceKey: occKey, state: 'settled', asked: schedulerRuntime.askedFor.delete(task.id) || schedMode === 'manual' } };   // asked:有人在等这一次,不是巡检(13i)
          },
          requestMeta: { taskId: task.id, runId, occurrenceKey: occKey, ...(task.payload.kind === 'playbook' ? { playbookRevision: task.payload.revision } : {}) },
          onEvent,
        });
      } catch (e) {
        if (e?.code === 'SCHEDULER_OUTCOME_UNCERTAIN') throw e;
        if (e?.code === 'RETRY_HELD') withdrawn = 'stopped';
        error = String((e && e.message) || e).slice(0, 400);
        // 8a:目标线程(existing-session)此刻有一个别处发起的回合在跑 —— runSessionTurn 在起回合【之前】
        // 就回 409,一个字节都没动那条线程。这不是这条任务的失败:修前记成 failed、计入连败,用户在那条线程里
        // 连着聊三次就把任务熔断停用了。判据只认稳定错误码,不认文案。
        if (e && ['SESSION_TURN_BUSY_ELSEWHERE', 'DELIVERY_CHANGED'].includes(e.code)) { targetBusy = true; targetBusySource = String(e.turnSource || ''); } else noModel = isModelRefusal(e);
      } finally {
        if (authority) authority.dispose();
        if (timer) { clearTimeout(timer); timer = null; }
        // 挡回我们的若是【另一个定时回合】(两条任务同刻指向同一条既有线程,见 10 runSessionTurn 的同源忙判定),
        // 表里那一格是它正在用的无人值守等待窗口(两边写进去的值相同)—— 在这里删掉,它后面的批准就退回 120 秒的默认窗口。
        if (!(targetBusy && targetBusySource === 'scheduler')) schedulerAskWaitSessions.delete(sessionId);
      }
      // 成败口径与 10 写成败账同源:取【内层】 result.result.ok ——
      // 外层 ok 只表示「这次调用完成了」,一条 HTTP 500 的回合外层仍然是 ok:true(116-4 实测)。
      ran = !!result && result.ran !== false; turnSeq = Math.max(0, Number(result && result.turnSeq) || Number(session.turnSeq) || 0);
      ({ outcome, error } = schedulerTurnOutcome(result, { error, timedOut, queueTimedOut, permissionDenied, desktopRefused, stoppedByKey }));
      stopped = !queueTimedOut && !timedOut && (result?.stopped || turnResultStopped(result?.result));
      if (withdrawn || targetBusy || queueTimedOut || noModel) {
        // 8a:按「这一次不跑」记 skipped(与撞上限同一个结果值,原因 target_busy),不计连败;日程推进到【下一个】
        // 时点(收尾段对非 manual 一律如此)—— 不选「下一拍重试」:用户在那条线程里一聊半小时,每 30 秒一拍的
        // 重试会在他每说完一句话的空档里立刻插进一个定时回合,而 cron 的下一个时点本来就是这条任务的节奏。
        // 登记时预扣的两份当日计数退回(什么都没跑,不该占今天的上限)。
        // 排队超时(queue_timeout)同一口径:回合在 13n 仲裁器里排了一整个超时都没轮到(并发位 / 同文件夹写锁 / 预算被别的线程占着),
        // 计时器已把它撤出队列、什么都没跑 —— 那是工作台忙,不是这条任务的错,不该计入连败(修前记 failed/timeout 还让回合排到后照跑)。
        // 没有模型能答(no_model):也是什么都没跑。这条任务暂停、只提醒一次(收尾段);线程上有一张等人选模型的卡片,选好之后由人重新打开。
        outcome = 'skipped'; refundDailyCounts = true;
        error = withdrawn || (noModel ? 'no_model' : targetBusy ? (Number.isSafeInteger(before?.turnSeq) ? 'thread_changed' : 'target_busy') : 'queue_timeout');
      }
      // runSessionTurn commits schedulerOutcome behind its existing outcome fence.
      // A returned turn has published result/quiet before inbox consumption.
      }
    }
    }
  } catch (e) {
    // 登记没存下(inFlightRunId 已经退回去了):这一次没有开始,也就没有尾可收。下一拍再来。
    if (!fireBase || task.state.inFlightRunId !== runId || schedulerIsWorkDataError(e) || e?.code === 'SCHEDULER_OUTCOME_UNCERTAIN') throw e;
    outcome = 'failed';
    error = 'dispatch_error: ' + String((e && (e.code || e.message)) || e).slice(0, 380);
    try { logEvent({ kind: 'scheduler_fire_error', taskId: task.id, runId, detail: String((e && e.message) || e).slice(0, 400) }); } catch { /* 观测不反噬 */ }
  }

  // ── ④ 收尾 ────────────────────────────────────────────────────────────────
  schedulerMaybeCrash('before-reconcile');
  let journaled = false, saved = null;   // 已经存进任务表的那一次收尾。后面的记账没写成而再来时,不把它算第二遍
  const close = () => schedulerTaskAdmission(async operation => {
    await schedulerFirePreflight();
    if (!saved) {
    const finishedMs   = schedulerClockNow();
    const moved = JSON.stringify(executionTask.schedule) !== JSON.stringify(task.schedule);
    const expired = error === 'grace_expired' && schedulerAgainOf(task, schedDueMs);
    const again = moved || schedMode === 'manual' ? 0 : schedulerTryAgain(task, { dueMs: schedDueMs, nowMs: finishedMs, error: stopped ? 'stopped' : error, worked, target: executionTask.target, sessionId, turnSeq });
    const byHand = schedMode === 'manual' && schedulerDoneByHand(task, { outcome, worked: worked || stopped, sessionId, turnSeq });
    if (refundDailyCounts || again) schedulerRefundRun(task, day);
    task.state.inFlightRunId = '';
    delete task.state.inFlightSnapshot;
    task.state.lastResult = outcome;
    // skipped(撞上限 / 8a 目标线程忙)既不是失败也不是成功:连败计数原样不动(与上面撞上限那一支同口径)。
    // needs_you(等你批准 / 操作可能已经执行)不计连败,并与其它非失败结果一样把连败清零:回合确实跑起来并动了手,
    // 停在要人核对的地方 —— 它不是「这条任务本身坏了」的证据,连着几次也不熔断;每一次都单独发 needs_you 通知。
    if (outcome === 'failed') task.state.consecutiveFailures = (Number(task.state.consecutiveFailures) || 0) + (again ? 0 : 1);
    else if (outcome !== 'skipped') task.state.consecutiveFailures = 0;
    const tripped = task.state.consecutiveFailures >= SCHEDULER_LIMITS.consecutiveFailuresTrip, paused = noModel && task.state.enabled;
    if (tripped || paused) {
      task.state.enabled = false; ActivityHooks.record('ruyi', 'schedule', { did: 'off' });      // 熔断优先于重试(29 号文 §10)
    }
    // manual(「再跑一次」)不动 nextFireAt:它是计划之外的一个新 occurrence,不该把日程往后推。
    const rolledBack = schedMode !== 'manual' && finishedMs < schedDueMs;
    if (rolledBack || (!moved && (schedMode !== 'manual' || byHand))) {
      const editedMs = moved ? nextFireAt(task.schedule, finishedMs) : null;
      const fromMs = expired?.dueMs ?? (rolledBack ? schedDueMs : finishedMs);
      const nextMs = again || (editedMs != null && editedMs < schedDueMs ? editedMs : nextFireAt(task.schedule, fromMs));
      task.state.nextFireAt = nextMs == null ? '' : new Date(nextMs).toISOString();
    }
    task.updatedAt = new Date(finishedMs).toISOString();
    await schedulerSaveTasks(operation);
    saved = { finishedMs, again: again ? task.state.again.at : '', tripped, paused };
    }
    const { finishedMs, again, tripped, paused } = saved;
    if (!journaled) await schedulerAppendFire({
      ...fireBase, phase: 'reconciled', outcome,
      ...(error ? { error } : {}),
      ...(sessionId ? { sessionId } : {}),
      durationMs: Math.max(0, finishedMs - startedMs),
      costTokens,
      ...(tripped ? { tripped: true } : {}), ...(again ? { again } : {}),
    });
    schedulerEmitChanged(task.id, 'reconciled', outcome);
    if (tripped || paused) {
      void schedulerNotify('onSchedulerNotice', {
        kind: tripped ? 'tripped' : 'no_model', taskId: task.id, title: task.title, ...(paused ? { sessionId } : {}),
        occurrenceKey: occKey, mode: schedMode, at: new Date(finishedMs).toISOString(),
        consecutiveFailures: task.state.consecutiveFailures,
      });
    } else if (error === 'grace_expired' || SCHEDULER_NOT_REACHED.has(error) && schedMode !== 'manual' && !task.state.nextFireAt) {   // 只排了这一次,宽限期也过了
      void schedulerNotify('onSchedulerNotice', { kind: 'skipped', taskId: task.id, title: task.title, occurrenceKey: occKey, mode: schedMode, at: new Date(finishedMs).toISOString(), reason: error });
    } else if (outcome === 'needs_you') {
      // reason 让通知分清「等你批准」与「操作可能已经执行、先核对」(13t SCHEDULER_NOTICE_TEXT.needs_you)。
      void schedulerNotify('onSchedulerNotice', {
        kind: 'needs_you', taskId: task.id, title: task.title,
        occurrenceKey: occKey, mode: schedMode, at: new Date(finishedMs).toISOString(), sessionId,
        ...(error ? { reason: error } : {}),
      });
    } else if (outcome === 'failed' && !again && (executionTask.payload.kind === 'playbook' || (executionTask.target.steward === true ? error !== 'stopped' : !ran && schedMode !== 'manual'))) {   // 由管家自己看的没有线程,一个回合都没起来的(指名的线程没了)也不会有别处说;用户自己按停的不用说,手动的当场就知道
      void schedulerNotify('onSchedulerNotice', { kind: 'failed', taskId: task.id, title: executionTask.title,
        occurrenceKey: occKey, mode: schedMode, at: new Date(finishedMs).toISOString(), sessionId, reason: error });
    }
    if (receipt) Object.assign(receipt, { ran }, error ? { error } : {});
    return outcome;
  }, 4096);
  return schedulerSaveCompletion(close, fireBase, receipt?.savePending && (async () => {
    receipt.savePending({ savePending: true, outcome });
    // The journal may still be writable. Keep the dispatch lock until the task table is saved.
    if (!saved && !journaled) journaled = await schedulerAppendFire({ ...fireBase, phase: 'reconciled', outcome, error, sessionId,
      durationMs: Math.max(0, schedulerClockNow() - startedMs), costTokens }).then(() => true, () => false);
  }));
}
async function schedulerSaveCompletion(close, { taskId, runId }, pending) {
  // 任务表这一刻存不了(被备份、杀毒占着,磁盘满):隔一会儿再收尾,越隔越久,直到收成。修前就此放弃,任务一直算「正在跑」,重启之前再也不跑。
  for (let wait = 250; ; wait = Math.min(wait * 2, 30000)) {
    try { return await close(); }
    catch (failure) {
      const code = String((failure && failure.cause && failure.cause.code) || (failure && failure.code) || '');
      if (!/^E[A-Z]+$/.test(code)) throw failure;
      if (wait === 250) logEvent({ kind: 'scheduler_close_waits', taskId, runId, code });
      if (pending) await pending();
      await new Promise(resolve => { const timer = setTimeout(resolve, wait); if (timer.unref) timer.unref(); });
    }
  }
}

// ── tick ────────────────────────────────────────────────────────────────────
// C18(code-review 已知债修复,127 波 2-ter 曾登记「等锁期间整个调度器停摆」、13s:509-512 头注 ——
// 见 schedulerFireOnce 里那一段):派单即返回,不等它收尾。旧写法在这里 `await schedulerFireOnce(...)`,
// 于是一条任务的回合只要在 13n 仲裁器里排队(并发位满 / 同 cwd 写锁 / 预算)或者本身跑得慢,
// 同一拍里排在它后面的其它到点任务【连派单都派不出去】—— 不是「跟着变慢」,是「压根没被尝试」。
// 现在 for/while 循环体只管调用 schedulerDispatchFire(不 await 它),真正的登记 / 派单 / 收尾仍在
// schedulerFireOnce 内部完成,只是不再拿一条任务的完成来做另一条任务能不能开始的闸门。
function schedulerDispatchFire(task, mode, dueMs, fromRecoveryQueue = false) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
  schedulerRuntime.inFlightTaskIds.add(task.id);
  schedulerFireOnce(task, mode, dueMs, fromRecoveryQueue)
    .catch(e => {
      schedulerRuntime.lastError = String((e && e.message) || e).slice(0, 400);
      try { logEvent({ kind: 'scheduler_tick_error', detail: schedulerRuntime.lastError, taskId: task.id }); } catch { /* ignore */ }
    })
    .then(() => { schedulerRuntime.inFlightTaskIds.delete(task.id); });
}
// 「立即运行」的共用口:HTTP 的 POST /:id/run-now 与管家的 steward_schedule_run_now(13t)走同一份。
// 闸只挡【这一条任务自己】:落盘的 task.state.inFlightRunId(登记成功之后)或进程内的 inFlightTaskIds(调用前就写下,
// 与 tick 的派单共用同一张表)。不看 ticking —— 别的任务在跑、tick 正在派单,都不是这一条不能手动跑一次的理由
// (hunt2-P10 修的是 HTTP 那一半;修前管家那一半仍拿 ticking 当全局并发 1 的闸:任何一条在跑就拒,
// 自己跑的时候还整段占着 ticking,把 tick 一起挡住)。
// 「再跑一次」是一个【新】 occurrence(mode:'manual'),不是对旧那次的重试(37 号文 §1)。
// occurrenceKey = taskId@dueIso,而 dueIso 取「此刻」—— 同一毫秒里按两下(假时钟下更是必然,时钟是钉死的)
// 会撞出同一个 key,那就变成「同一 occurrence 的第二次尝试」,与承诺投影的语义相反。往后挪到第一个没被用过的
// 毫秒:生产上这一步恒是无操作,只有钉死时钟的 e2e 会走进循环。
// 返回 { busy: true }(这一条正在跑,调用方各按自己的信封拒)或 { busy: false, outcome, error? }(error 同 fires 行的 error)。
function schedulerTaskBusy(task) {
  return !!(task && (task.state.inFlightRunId || schedulerRuntime.inFlightTaskIds.has(task.id)));
}
async function schedulerRunNow(task, route = null, receipt = {}) {   // receipt:还在跑的时候就能看的那几格(sessionId = 线程定下来了)
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('scheduler-manual')) return WorkDataMaintenanceHooks.run('scheduler-manual', () => schedulerRunNow(...arguments));
  if (schedulerTaskBusy(task)) { schedulerRuntime.askedFor.add(task.id); return { busy: true, outcome: '' }; }
  let manualDueMs = schedulerClockNow();
  while (schedulerRuntime.attempts.has(occurrenceKey(task.id, manualDueMs))) manualDueMs += 1;
  schedulerRuntime.inFlightTaskIds.add(task.id);
  try {
    Object.assign(receipt, { route, occurrenceKey: occurrenceKey(task.id, manualDueMs) });
    const outcome = await schedulerFireOnce(task, 'manual', manualDueMs, false, receipt);
    return { busy: false, outcome, ...(receipt.error ? { error: receipt.error } : {}) };
  }
  finally { schedulerRuntime.inFlightTaskIds.delete(task.id); }
}

// `ticking` 只挡「同一个定时器触发两次并发 tick」的重入 —— 不再是「等全部到点任务跑完」的闸,
// 派单全走 schedulerDispatchFire,tick 本体现在是一段纯同步的派单决策(见上)。
async function schedulerTick() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
  if (schedulerRuntime.ticking) return;
  schedulerRuntime.ticking = true;
  const generation = schedulerRuntime.generation;
  try {
    // hunt3:总开关是【活的】。startScheduler 只在启动时读一次 schedulerEnabledV1,修前用户在设置里把它关掉之后
    // interval 照跑、到点照派(「关了所有定时承诺一起停」只在重启后才兑现)。每一拍先重读配置(readConfig 走
    // 文件指纹缓存,一拍一次 stat),关着就这一拍什么都不做 —— 不派单、不动补跑队列、不写盘;interval 留着,
    // 用户再打开时下一拍就接着走,不必重启。已经派出去的那一次照常收尾(它的回合可能已经在跑)。
    const liveConfig = await readConfig().catch(() => null);
    if (liveConfig && !schedulerEnabled(liveConfig)) return;
    if (generation !== schedulerRuntime.generation) return;
    await schedulerLoad();
    if (generation !== schedulerRuntime.generation) return;
    const shift = schedulerClockNow() - os.uptime() * 1000, jumped = Math.abs(shift - schedulerRuntime.clockShift) > 60000;   // 时钟被拨过
    schedulerRuntime.clockShift = shift;
    await schedulerTaskAdmission(async operation => {
      await schedulerFirePreflight();
      if (jumped && !schedulerRuntime.nextTimesUnsaved) schedulerRealign(schedulerClockNow());
      if (schedulerRuntime.nextTimesUnsaved) await schedulerSaveTasks(operation);
    });
    // A failed registration can leave the durable queued snapshot intact after
    // its in-memory selection was consumed. Re-select that same identity only.
    for (const task of schedulerRuntime.tasks) {
      const pending = task.state.queuedOccurrence;
      if (pending && !schedulerRuntime.lateQueue.some(row => row.taskId === task.id && row.dueMs === pending.dueMs)) schedulerRuntime.lateQueue.push({ taskId: task.id, dueMs: pending.dueMs });
    }
    // ① 启动恢复排的补跑(只跑一次:出队即消费)
    for (let queuedCount = schedulerRuntime.lateQueue.length; queuedCount > 0; queuedCount--) {
      if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
      if (generation !== schedulerRuntime.generation) return;
      const queued = schedulerRuntime.lateQueue.shift();
      const task = schedulerRuntime.tasks.find(row => row.id === queued.taskId);
      if (!task) continue;
      if ((!task.state.enabled && queued.mode !== 'manual') || task.state.inFlightRunId || schedulerRuntime.inFlightTaskIds.has(task.id)) {
        schedulerRuntime.lateQueue.push(queued);
        continue;
      }
      schedulerDispatchFire(task, queued.mode || 'late', queued.dueMs, true);
    }
    // ② 到点的任务。按 nextFireAt 升序派单 —— 同一拍里两条都到点时,先到的先派单,但谁先【收尾】
    // 不再由派单顺序决定(哪条的回合先跑完,哪条先 reconciled)。
    const now = schedulerClockNow();
    const due = schedulerRuntime.tasks
      .map(task => ({ task, dueMs: Date.parse(task.state.nextFireAt) }))
      .filter(({ task, dueMs }) => task.state.enabled && !schedulerTaskBusy(task) && dueMs <= now)
      .sort((a, b) => a.dueMs - b.dueMs);
    for (const { task, dueMs } of due) {
      if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
      if (generation !== schedulerRuntime.generation) return;
      // A previous missed-skip can await task ownership. Keep its peers'
      // selected due times, and let the next tick see any calendar edits.
      if (!task.state.enabled || schedulerTaskBusy(task) || Date.parse(task.state.nextFireAt) !== dueMs) continue;
      // hunt2-P5:进程一直活着、但机器睡过去/时钟跳过去的那一类「错过」,修前 tick 一律当准点跑
      // (onMissed:'skip' 与 graceMinutes 只在启动恢复里生效;实测晚 11 小时仍记 ontime)。
      // 迟到在 SCHEDULER_ONTIME_SLACK_MS 之内是 tick 粒度的正常抖动,照旧准点;超过它才按与启动恢复
      // 同一套判据(missedOccurrence):宽限内且 run-once-late → 以 late 补跑一次;否则记 skipped、推进。
      const missed = missedOccurrence(task, now);
      if (missed && (missed.lateByMs > SCHEDULER_ONTIME_SLACK_MS || !missed.withinGrace && schedulerAgainOf(task, dueMs))) {
        if (missed.runLate) { schedulerDispatchFire(task, 'late', dueMs); continue; }
        await schedulerTaskAdmission(async operation => {
          await schedulerFirePreflight();
          if (generation !== schedulerRuntime.generation || !schedulerRuntime.tasks.includes(task)
            || !task.state.enabled || schedulerTaskBusy(task)) return;
          const skippedAt = schedulerClockNow(), currentMiss = missedOccurrence(task, skippedAt);
          if (!currentMiss || currentMiss.dueMs !== dueMs || currentMiss.runLate
            || currentMiss.lateByMs <= SCHEDULER_ONTIME_SLACK_MS && (currentMiss.withinGrace || !schedulerAgainOf(task, dueMs))) return;
          const nextMs = await schedulerRecordMissedSkip(task, currentMiss, skippedAt);
          await schedulerSaveTasks(operation);
          if (nextMs != null && nextMs <= now) due.push({ task, dueMs: nextMs });
        }, 4096);
        continue;
      }
      schedulerDispatchFire(task, 'ontime', dueMs);
    }
  } catch (e) {
    schedulerRuntime.lastError = String((e && e.message) || e).slice(0, 400);
    try { logEvent({ kind: 'scheduler_tick_error', detail: schedulerRuntime.lastError }); } catch { /* ignore */ }
  } finally {
    schedulerRuntime.ticking = false;
  }
}

// 每一拍各有各的维护准入。启动后的第一拍尤其不能搭在启动预热的那一份里:预热先收尾的话,这一拍派出去的补跑当场被拒,而它的时点已经推过去了 ——
// 错过的那一次既没有补跑,也没有一行记录。
function schedulerTickNow() { void (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.schedulerTick ? WorkDataMaintenanceHooks.schedulerTick() : schedulerTick()); }
// 红线⑤:**零任务不起 interval**。任何一次任务表变化之后都要重算一次这件事 ——
// 建第一条任务时把表从空变成非空,那一刻才该起;删掉最后一条时立刻停。
function schedulerEnsureTimer() {
  if (!schedulerRuntime.enabled || !schedulerRuntime.started) return;
  const wanted = schedulerRuntime.tasks.length > 0 || schedulerRuntime.lateQueue.length > 0;
  if (wanted && !schedulerRuntime.timer) {
    schedulerRuntime.timer = setInterval(schedulerTickNow, schedulerTickMs());
    if (schedulerRuntime.timer && typeof schedulerRuntime.timer.unref === 'function') schedulerRuntime.timer.unref();
  } else if (!wanted && schedulerRuntime.timer) {
    clearInterval(schedulerRuntime.timer);
    schedulerRuntime.timer = null;
  }
}

// ── 生命周期 ────────────────────────────────────────────────────────────────
// schedulerEnabledV1 !== true 时【立即返回且什么都不做】:不建目录、不读盘、不起 interval(红线⑤)。
async function startScheduler(schedConfig) {
  if (schedulerRuntime.started) return false;
  if (!schedulerEnabled(schedConfig)) { schedulerRuntime.enabled = false; schedulerRuntime.awaitingEnable = true; return false; }
  schedulerRuntime.awaitingEnable = false;
  schedulerRuntime.enabled = true;
  schedulerRuntime.started = true;
  schedulerRuntime.closed = false;
  schedulerRuntime.generation += 1;
  let rows;
  try { rows = await schedulerLoad(); }
  catch (error) {
    schedulerRuntime.started = false; schedulerRuntime.startDeferred = true;
    schedulerRuntime.generation += 1;
    throw error;
  }
  if (!schedulerRuntime.loaded) {
    // hunt2-P6:任务表在却读不出来 —— 不恢复、不起 interval(恢复会写盘)。退回「未启动」,路由闸下次装载成功时再起。
    schedulerRuntime.started = false;
    schedulerRuntime.startDeferred = true;
    return false;
  }
  schedulerRuntime.startDeferred = false;
  try { await schedulerRecover(rows || await schedulerReadFireRows().catch(() => [])); }   // 页面先来问过,任务表就已经装好了、不再交回历史:自己读,没收尾的那一次照样补上结尾
  catch (error) { schedulerRuntime.started = false; schedulerRuntime.startDeferred = true; schedulerRuntime.generation += 1; throw error; }
  schedulerEnsureTimer();
  // 起完就先跑一拍(不等第一个 30 s):补跑队列与「服务没开着的时候刚好到点」都该立刻见效。
  setImmediate(schedulerTickNow);
  try { logEvent({ kind: 'scheduler_started', tasks: schedulerRuntime.tasks.length, late: schedulerRuntime.lateQueue.length }); } catch { /* ignore */ }
  return true;
}
function stopScheduler() {
  schedulerRuntime.awaitingEnable = false;
  schedulerRuntime.closed = true;
  schedulerRuntime.generation += 1;      // 在途 tick 看见代际变了就尽快退出
  if (schedulerRuntime.timer) { clearInterval(schedulerRuntime.timer); schedulerRuntime.timer = null; }
  schedulerRuntime.started = false;
}
// 启动时关着、之后被打开:听 01 writeConfig 派的 'config.written'(只带开关位)。关着的那段时间这里什么都不做 ——
// 不起 interval、不建目录、不读盘(红线⑤原样成立);打开那一刻走的就是启动那一条 startScheduler(装载、恢复、
// 有任务才起 interval、先跑一拍)。运行中关闭时同步作废在途 tick,避免它在 await readConfig 之后拿旧的
// 开启快照继续派单;interval 留着,再打开仍由下一拍重读配置接着走。
// 装在模块加载期,进程生命周期内不卸(同 13i / 13r 的订阅纪律);订阅者只排一个异步启动,不回流到写路径。
RUYI_EVENTS.subscribe((name, payload) => {
  if (name !== 'config.written') return;
  if (schedulerRuntime.started && payload && payload.schedulerEnabledV1 === false) {
    schedulerRuntime.generation += 1;
    return;
  }
  if (!schedulerRuntime.awaitingEnable || schedulerRuntime.started) return;
  if (!(payload && payload.schedulerEnabledV1 === true)) return;
  void startScheduler({ schedulerEnabledV1: true }).catch(() => {});
});

// e2e 的观测面(不落盘、不改状态)。「零任务零 interval」这条红线就靠 timerActive 钉。
function schedulerRuntimeSnapshot() {
  return {
    enabled: schedulerRuntime.enabled,
    started: schedulerRuntime.started,
    timerActive: !!schedulerRuntime.timer,
    tickMs: schedulerTickMs(),
    taskCount: schedulerRuntime.tasks.length,
    fireSeq: schedulerRuntime.fireSeq,
    lateQueued: schedulerRuntime.lateQueue.length,
    firedTotal: schedulerRuntime.firedTotal,
    lastError: schedulerRuntime.lastError,
  };
}

// ── API(§3.3)───────────────────────────────────────────────────────────────
// 鉴权沿用 01b-route-auth.js 的表(六条一律 token;body-token 永远够不着写面 —— 29 号文 §10);
// 表是权威,handler 不另写一道自查(同 /api/steward/*)。
function schedulerPublicTask(schedTask, schedLocale) {
  const described = describeSchedule(schedTask.schedule, schedLocale);
  return {
    id: schedTask.id,
    title: schedTask.title,
    // K7 前端(rail-pocket / steward-drawer「接下来」/ steward-settings)读的就是 nextRunAt 与 enabled。
    // name 是它那份前向兼容读法的第二个候选键,一并给上,省得前端两处各写一个回落。
    name: schedTask.title,
    nextRunAt: schedTask.state.nextFireAt,
    enabled: schedTask.state.enabled,
    createdAt: schedTask.createdAt,
    updatedAt: schedTask.updatedAt,
    createdBy: schedTask.createdBy,
    revision: schedTask.revision,
    schedule: schedTask.schedule,
    payload: schedTask.payload,
    target: schedTask.target,
    autonomy: schedTask.autonomy,
    policy: schedTask.policy,
    state: schedTask.state,
    describeKey: described.key,
    describeParams: described.params,
  };
}
// fires 的多行(registered/dispatched/running/reconciled)是【同一次运行】的四段;对外按 runId 合成
// 一行「一次运行」。同 occurrence 的多次尝试是多个 runId,各占一行(executionGeneration 区分)。
function schedulerMergeRuns(schedRows, schedTaskId) {
  const byRun = new Map();
  for (const row of schedRows) {
    if (String(row.taskId || '') !== String(schedTaskId)) continue;
    const key = String(row.runId || '') || ('nore:' + String(row.seq));
    const entry = byRun.get(key) || { runId: String(row.runId || ''), firedAt: String(row.at || ''), phase: '', outcome: '' };
    entry.seq = Number(row.seq) || entry.seq || 0;
    entry.occurrenceKey = String(row.occurrenceKey || entry.occurrenceKey || '');
    entry.dueAt = String(row.dueAt || entry.dueAt || '');
    entry.mode = String(row.mode || entry.mode || '');
    entry.executionGeneration = Number(row.executionGeneration) || entry.executionGeneration || 0;
    entry.phase = String(row.phase || entry.phase || '');
    if (row.sessionId) entry.sessionId = String(row.sessionId);
    if (Number.isSafeInteger(Number(row.turnSeq)) && Number(row.turnSeq) > 0) entry.turnSeq = Number(row.turnSeq);
    if (row.outcome) entry.outcome = String(row.outcome);
    if (row.error) entry.error = String(row.error);
    if (row.durationMs != null) entry.durationMs = Number(row.durationMs) || 0;
    if (row.costTokens != null) entry.costTokens = Number(row.costTokens) || 0;
    if (row.snapshot) entry.snapshot = row.snapshot;
    if (row.tripped) entry.tripped = true;
    if (typeof row.again === 'string') entry.again = row.again;   // true: only back to "not begun yet" (schedulerRunLook)
    byRun.set(key, entry);
  }
  return [...byRun.values()].sort((a, b) => (b.seq || 0) - (a.seq || 0));
}
function schedulerLocaleOf(req) {
  const raw = String((req && req.headers && req.headers['accept-language']) || '');
  return /^en/i.test(raw) ? 'en' : 'zh';
}

// 六条路由共用的前置:读配置 → 开关关就 409(路由清册不因开关变化,与 /api/steward/* 的
// steward.disabled 同款)→ 装载任务表。返回 locale;返回 '' 表示已经答过了(调用方直接 return)。
// **故意不在函数开头写 `if (!pathname.startsWith('/api/scheduler/')) return;` 这样的前缀早退守卫**:
// 路由清册的扫描器会把它认成一个判定点,于是清册里凭空多出一条「无鉴权首配」的裸前缀死路由
// (13r 的头注里记着同一条坑)。改成六个分支各调一次本函数,顺带也不让无关请求付一次 readConfig。
async function schedulerRouteGate(req, res) {
  const config = await readConfig();
  if (!schedulerEnabled(config)) {
    send(res, apiFailure('scheduler.disabled', {}, 'the scheduler is turned off (schedulerEnabledV1)', 409));
    return '';
  }
  await schedulerLoad();
  if (!schedulerRuntime.loaded) {
    send(res, apiFailure('scheduler.unavailable', {}, 'the scheduler task table exists but could not be read; nothing was changed', 503));
    return '';
  }
  // hunt2-P6:启动那一刻读失败而没起来的调度器,在这里装载成功后补起(startScheduler 自己幂等)。
  // 启动时关着、之后开着(配置被手改、没经 writeConfig 那一声)的同样在这里补起。
  if ((schedulerRuntime.startDeferred || schedulerRuntime.awaitingEnable) && !schedulerRuntime.started) await startScheduler(config);
  return schedulerLocaleOf(req);
}

async function handleSchedulerApiRoutes(req, res, pathname) {
  if (req.method === 'POST' && pathname === '/api/scheduler/tasks/preview') {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    let body;
    try {
      body = await readJsonBody(req);
      body = await schedulerBindPlaybookBody(body, schedulerRuntime.tasks.find(task => task.id === body.taskId));
    }
    catch (error) { if (schedulerIsWorkDataError(error)) throw error; return send(res, apiFailure('api.body_invalid', {}, 'invalid JSON body', 400)); }
    const now = schedulerClockNow();
    const normalized = normalizeSchedulerTask({ ...body, id: '', revision: 0, workdir: '' }, now);
    if (!normalized.ok) return send(res, apiFailure('scheduler.' + (normalized.about || normalized.code), {}, normalized.message, 400));
    const times = [];
    let cursor = now;
    for (let index = 0; index < 5; index++) {
      const next = nextFireAt(normalized.task.schedule, cursor);
      if (next == null) break;
      times.push(new Date(next).toISOString()); cursor = next;
    }
    return send(res, json({ ok: true, times, timezone: normalized.task.schedule.tz, task: schedulerPublicTask(normalized.task, locale) }));
  }
  if (req.method === 'GET' && pathname === '/api/scheduler/tasks') {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    return send(res, json({
      ok: true,
      nowMs: schedulerClockNow(),
      tasks: schedulerRuntime.tasks.map(task => schedulerPublicTask(task, locale)),
    }));
  }

  if (req.method === 'POST' && pathname === '/api/scheduler/tasks') {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    let body = {};
    try { body = await readJsonBody(req); } catch { return send(res, apiFailure('api.body_invalid', {}, 'invalid JSON body', 400)); }
    body = await schedulerBindPlaybookBody(body);
    if (schedulerRuntime.tasks.length >= SCHEDULER_LIMITS.maxTasks) {
      return send(res, apiFailure('scheduler.capacity_exceeded', { max: SCHEDULER_LIMITS.maxTasks },
        'at most ' + SCHEDULER_LIMITS.maxTasks + ' scheduler tasks', 409));
    }
    // workdir 是服务端自有字段(127 波 2-ter S-b,见 06j ⑦ 段):新建时一律剥掉,调用方写不进来。
    const normalized = normalizeSchedulerTask({ ...body, id: '', revision: 0, workdir: '', state: { enabled: !body.state || body.state.enabled !== false } }, schedulerClockNow());
    if (!normalized.ok) return send(res, apiFailure('scheduler.' + (normalized.about || normalized.code), {}, normalized.message, 400));
    normalized.task.id = makeId('sch');
    await schedulerTaskAdmission(async operation => {
      if (schedulerRuntime.tasks.length >= SCHEDULER_LIMITS.maxTasks) throw Object.assign(new Error('scheduler.capacity_exceeded'), { code: 'scheduler.capacity_exceeded', apiCode: 'scheduler.capacity_exceeded', statusCode: 409 });
      schedulerTaskEncodingPreflight({ ...schedulerTaskPayload(), tasks: [...schedulerRuntime.tasks, normalized.task, ...schedulerRuntime.opaqueTasks] }, operation);
      schedulerRuntime.tasks.push(normalized.task);
      await schedulerSaveTasks(operation);
    });
    schedulerEnsureTimer();
    schedulerEmitChanged(normalized.task.id, 'created', ''); ActivityHooks.record('you', 'schedule', { did: 'added' });
    return send(res, json({ ok: true, task: schedulerPublicTask(normalized.task, locale) }));
  }

  if ((req.method === 'PATCH' || (req.method === 'POST' && req.headers['x-http-method'] === 'PATCH'))
      && pathname.match(/^\/api\/scheduler\/tasks\/([^/]+)$/)) {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    const id = safeDecodeURIComponent(pathname.slice('/api/scheduler/tasks/'.length));
    if (id === null) return send(res, apiFailure('scheduler.not_found', {}, 'no such scheduler task', 404));   // 坏编码(%zz):不是任何任务的 id,不再 URIError 500
    const index = schedulerRuntime.tasks.findIndex(task => task.id === id);
    if (index < 0) return send(res, apiFailure('scheduler.not_found', { id }, 'no such scheduler task', 404));
    let body = {};
    try { body = await readJsonBody(req); } catch { return send(res, apiFailure('api.body_invalid', {}, 'invalid JSON body', 400)); }
    // 读 body 期间表可能变过(并发 DELETE):按 id 重新找,不拿旧下标。
    const current = schedulerRuntime.tasks.find(task => task.id === id);
    if (!current) return send(res, apiFailure('scheduler.not_found', { id }, 'no such scheduler task', 404));
    body = await schedulerBindPlaybookBody(body, current);
    // 部分更新:只认这五个顶层键,其余一律不动(id/createdAt/createdBy/revision 由服务端管)。
    // 127 波 2-ter:改档位就走这里 —— target 是整份替换(target.tier 随之生效或消失),不另开工具。
    // workdir 同属服务端自有(S-b):body 里带了也不认,永远取 current 那一份(显式写出来,不靠 ...current 的顺序)。
    const expectedRevision = current.revision, wasOn = current.state.enabled;
    const invalid = await schedulerTaskAdmission(async operation => {
      if (!schedulerRuntime.tasks.includes(current) || current.revision !== expectedRevision) throw schedulerStorageFailure('task_changed');
      // Fire registration/reconciliation changes runtime state without changing the
      // user revision. Merge it only after entering the task owner, never before queuing.
      const merged = {
        ...current,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.schedule !== undefined ? { schedule: body.schedule } : {}),
        ...(body.payload !== undefined ? { payload: body.payload } : {}),
        ...(body.target !== undefined ? { target: current.target.steward === true ? body.target : { ...body.target, steward: false } } : {}),   // 170-10:已有的任务保持原样,改不成由管家自己看的那一种
        ...(body.autonomy !== undefined ? { autonomy: body.autonomy } : {}),
        ...(body.policy !== undefined ? { policy: body.policy } : {}),
        state: { ...current.state, ...(body.enabled !== undefined ? { enabled: body.enabled !== false } : {}) },
        id: current.id,
        createdAt: current.createdAt,
        createdBy: current.createdBy,
        revision: current.revision,
        workdir: String(current.workdir || ''),
      };
      const normalized = normalizeSchedulerTask(merged, schedulerClockNow());
      if (!normalized.ok) return normalized;
      normalized.task.revision = (Number(current.revision) || 0) + 1;
      // 计划没变时保住盘上的 nextFireAt(改个标题不该把下一次往后推);变了才用新算的那个。
      // 例外:从暂停(含熔断停用)里被重新打开 —— 暂停期间 tick 不碰这条任务,盘上的 nextFireAt 还停在暂停那一刻的
      // 旧时点上;保住它的话,恢复后第一拍就把暂停期间的时点当「错过」补跑一次(或记一条没人错过的 skipped)。
      // 此时用 normalizeSchedulerTask 刚按「此刻」算好的那个(与 13t schedulerToolSetEnabled 同口径)。
      for (const key of ['queuedOccurrence', 'inFlightSnapshot']) if (current.state[key]) normalized.task.state[key] = current.state[key];
      const resumedFromPause = normalized.task.state.enabled && !current.state.enabled;
      const again = normalized.task.state.again, moved = again && JSON.stringify(normalized.task.target) !== JSON.stringify(current.target);
      if (moved) normalized.task.state.again = { at: again.at, dueMs: again.dueMs, tries: again.tries };   // 换了去处:原来那条线程的号数说的不是新的这一条
      if (JSON.stringify(normalized.task.schedule) !== JSON.stringify(current.schedule)) schedulerDropAgain(normalized.task);
      else normalized.task.state.nextFireAt = resumedFromPause && !schedulerOnceSpent(current) ? schedulerResumedAt(normalized.task, schedulerClockNow()) : current.state.nextFireAt;
      normalized.task.state.inFlightRunId = current.state.inFlightRunId;
      // 从熔断里被重新打开:连败计数清零,否则下一次失败立刻再熔断。
      if (normalized.task.state.enabled && !current.state.enabled) normalized.task.state.consecutiveFailures = 0;
      // hunt2-P1:【原地】换内容,不换对象。在飞的 schedulerFireOnce 攥着的就是 current 这个对象 —— 修前这里
      // 换成新对象,在飞那一次收尾时把 inFlightRunId 清在已经不在表里的旧对象上,表里的新对象永远带着一个
      // 不会被清的 inFlightRunId(run-now 永远 409、tick 永远跳过,落盘后重启还会被当成崩溃残留)。
      // 在飞那一次此后读 task.state 拿到的是这里的新 state(已带着 inFlightRunId),收尾照常清掉它。
      schedulerTaskEncodingPreflight({ ...schedulerTaskPayload(), tasks: [...schedulerRuntime.tasks.map(task => task === current ? normalized.task : task), ...schedulerRuntime.opaqueTasks] }, operation);
      for (const key of Object.keys(current)) if (!Object.prototype.hasOwnProperty.call(normalized.task, key)) delete current[key];
      Object.assign(current, normalized.task);
      await schedulerSaveTasks(operation);
    });
    if (invalid) return send(res, apiFailure('scheduler.' + (invalid.about || invalid.code), {}, invalid.message, 400));
    schedulerEnsureTimer();
    schedulerEmitChanged(id, 'updated', ''); ActivityHooks.record('you', 'schedule', { did: current.state.enabled === wasOn ? 'changed' : wasOn ? 'off' : 'on' });
    return send(res, json({ ok: true, task: schedulerPublicTask(current, locale) }));
  }

  if ((req.method === 'DELETE' || (req.method === 'POST' && req.headers['x-http-method'] === 'DELETE'))
      && pathname.match(/^\/api\/scheduler\/tasks\/([^/]+)$/)) {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    const id = safeDecodeURIComponent(pathname.slice('/api/scheduler/tasks/'.length));
    if (id === null) return send(res, apiFailure('scheduler.not_found', {}, 'no such scheduler task', 404));   // 坏编码(%zz):不是任何任务的 id,不再 URIError 500
    const index = schedulerRuntime.tasks.findIndex(task => task.id === id);
    if (index < 0) return send(res, apiFailure('scheduler.not_found', { id }, 'no such scheduler task', 404));
    await schedulerTaskAdmission(async operation => {
      const liveIndex = schedulerRuntime.tasks.findIndex(task => task.id === id);
      if (liveIndex < 0) throw schedulerStorageFailure('task_changed');
      schedulerRuntime.tasks.splice(liveIndex, 1);
      await schedulerSaveTasks(operation);
    });
    // **删定义不删历史回执**(37 号文 §1):fires-v1.ndjson 一个字节都不动 —— 它是 append-only 的账,
    // 「这条任务当初真的跑过」是既成事实,不因为定义没了就该消失。
    schedulerEnsureTimer();
    schedulerEmitChanged(id, 'deleted', ''); ActivityHooks.record('you', 'schedule', { did: 'removed' });
    return send(res, json({ ok: true, id }));
  }

  if (req.method === 'POST' && pathname.match(/^\/api\/scheduler\/tasks\/([^/]+)\/run-now$/)) {
    const locale = await schedulerRouteGate(req, res); if (!locale) return;
    const id = safeDecodeURIComponent(pathname.slice('/api/scheduler/tasks/'.length, pathname.length - '/run-now'.length));
    if (id === null) return send(res, apiFailure('scheduler.not_found', {}, 'no such scheduler task', 404));   // 坏编码(%zz):不是任何任务的 id,不再 URIError 500
    const task = schedulerRuntime.tasks.find(row => row.id === id);
    if (!task) return send(res, apiFailure('scheduler.not_found', { id }, 'no such scheduler task', 404));
    // hunt2-P10:修前这里整段拿着 ticking(tick 重入闸),手动那一次的回合跑多久,其它任务就多久派不出单
    // (tick 一进来就 return)。现在只挡【这一条任务】—— 闸与新 occurrence 的取法都在 schedulerRunNow(与管家工具共用)。
    let savePending;
    const pending = new Promise(resolve => { savePending = resolve; });
    const ran = await Promise.race([schedulerRunNow(task, null, { savePending }), pending]);
    if (ran.savePending) return send(res, json({ ok: true, ...ran, task: schedulerPublicTask(task, locale) }, 202));
    if (ran.busy) return send(res, apiFailure('scheduler.busy', { id }, 'this task is already running', 409));
    return send(res, json({ ok: true, outcome: ran.outcome, task: schedulerPublicTask(task, locale) }));
  }

  if (req.method === 'GET' && pathname.match(/^\/api\/scheduler\/tasks\/([^/]+)\/runs$/)) {
    if (!(await schedulerRouteGate(req, res))) return;
    const id = safeDecodeURIComponent(pathname.slice('/api/scheduler/tasks/'.length, pathname.length - '/runs'.length));
    if (id === null) return send(res, apiFailure('scheduler.not_found', {}, 'no such scheduler task', 404));   // 坏编码(%zz):不是任何任务的 id,不再 URIError 500
    const query = new URL(req.url, 'http://127.0.0.1').searchParams;
    // **先取原值再转数字**:`Number(query.get('limit'))` 在没带这个参数时是 Number(null) === 0,
    // 而 0 会被 Number.isFinite 认成「用户真给了一个数」,再钳进 [1,50] 就变成 limit=1 ——
    // 于是设置面「最近 5 次」永远只显示 1 条。同一个模具在 01c-runtime-flags 的 memoryLimit 头注里
    // 已经被记过一次(Number(null)=0 被静默解读成「上限为 0」);本件 F6/G3 又当场抓到一次。
    const rawLimit = query.get('limit');
    const wanted = rawLimit == null || rawLimit === '' ? NaN : Number(rawLimit);
    const limit = Number.isFinite(wanted) ? Math.min(SCHEDULER_RUNS_LIMIT_MAX, Math.max(1, Math.round(wanted))) : SCHEDULER_RUNS_LIMIT_DEFAULT;
    const rows = await schedulerReadFireRows();
    // 删掉定义之后这条仍然读得出来(回执不随定义走)—— 所以这里【不】先查 tasks 表。
    const waits = schedulerPendingRetry(schedulerRuntime.tasks.find(task => task.id === id))?.at;   // 「几点再试一次」只对还等着的那一次说
    return send(res, json({ ok: true, taskId: id, runs: schedulerMergeRuns(rows, id).slice(0, limit).map(({ again, ...run }) => (again && again === waits ? { ...run, again } : run)) }));
  }
}
