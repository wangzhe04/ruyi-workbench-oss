// ============================================================================
// 第 117 波 T2(32 号文 §5「13h-steward-runner.js 2522 行」):管家的回合入口、到访、递话通道与 acts 落定。
//
// 落点(transport 层,manifest 中位于 13p-steward-runner-actions.js 之后、13h-steward-runner.js 之前)。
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
// 单管家并发 1 + 用户抢占(§11.3):
//   · 用户回合到达时,在途的【收件箱】回合被就地取消(停回合 + 该批事件重排到队列尾),用户永远优先;
//   · 收件箱回合到达时若有任何在途回合,事件回排队列、本次不跑(去抖定时器会再来一次);
//   · 用户回合撞用户回合:排队等前一个收尾(不取消 —— 用户自己的两句话都要答)。
// 128f-⑪:已经报过「留给你」的权限请求 id(每条只报一次;有界,超过 512 条先进先出)。
const stewardDeferredNotified = new Set();
// 2026-10(用户拍板「管家常常只说留给你、不表态 —— 加强」):已经追问过一次的权限请求 id(每条最多追问一次;有界同上)。
const stewardDecideNudged = new Set();
// hunt2-steward ①:排队等槽位的用户回合(到达先后;只有排头能认领。见 runStewardTurn 的等待循环)。
const stewardUserWaiters = [];
function stewardCircuitReply(circuit, trigger) {
  stewardRunnerRuntime.circuit = { ...circuit, at: nowIso() };
  const reply = { trigger, say: circuit.detail, why: '熔断', acts: [], actions: [], parsed: false, circuit };
  stewardRunnerRuntime.lastReply = { ...reply, at: nowIso() };
  logEvent({ kind: 'steward_circuit', circuit: circuit.kind, trigger });
  return { ok: false, circuit, ...reply };
}
async function runStewardTurn(input) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('steward-turn')) return WorkDataMaintenanceHooks.run('steward-turn', () => runStewardTurn(...arguments));
  const generation = stewardRunnerRuntime.conversationGeneration;
  const opts = (input && typeof input === 'object') ? input : {};
  const trigger = opts.trigger === 'inbox' ? 'inbox' : 'user';
  const onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : () => {};
  const events = Array.isArray(opts.events) ? opts.events : [];
  const config = await readConfig().catch(() => ({}));
  if (config.stewardEnabledV1 !== true) return stewardFail('steward.disabled', 'the workbench steward is disabled (stewardEnabledV1=false)');

  if (generation !== stewardRunnerRuntime.conversationGeneration || stewardRunnerRuntime.inflight?.kind === 'reset') {
    if (trigger === 'inbox') stewardRunnerRuntime.queue.push(...events);
    return stewardFail('steward.cancelled', '已开始新对话，这句没有送入新上下文');
  }
  const circuit = await stewardCircuitCheck(config, trigger);
  if (trigger === 'inbox') { if (circuit && circuit.kind === 'turns_per_hour') stewardStandsStill('hourly', circuit.limit); else stewardWorksAgain('hourly'); }   // 170-9:几点到几点停着
  if (generation !== stewardRunnerRuntime.conversationGeneration) {
    if (trigger === 'inbox') stewardRunnerRuntime.queue.push(...events);
    return stewardFail('steward.cancelled', '已开始新对话，这句没有送入新上下文');
  }
  if (circuit) {
    if (trigger === 'inbox' && events.length) { stewardRunnerRuntime.queue.push(...events); stewardRunnerRuntime.inboxStuck = true; }
    return stewardCircuitReply(circuit, trigger);
  }

  // 117l D3(§11.9):本次回合的登记项在入口就造好(含一个占位 promise)—— 等待循环退出
  // 之后必须【同步】认领 stewardRunnerRuntime.inflight,中间不能有 await:两个等待者否则会在同一
  // 微任务里一起冲出去,各自开一个回合。占位 promise 在本函数真正返回时才 resolve —— 于是
  // 等在后面的那一句话不仅等到回合跑完,还等到 stewardStampReply 把结构化结果盖完章。
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const entry = { kind: trigger, controller, cancelled: '', events, promise: null,
    ...(trigger === 'user' && opts.spoken === true ? { spoken: true } : {}),   // said, not typed (13ce)
    ...(trigger === 'user' && opts.startNew ? { startNew: opts.startNew } : {}) };   // 这一句之前按了「＋ 线程」或「另起一件」:13o 写进本回合的提示词
  let finishEntry = () => {};
  entry.promise = new Promise(resolve => { finishEntry = () => resolve(); });

  if (generation !== stewardRunnerRuntime.conversationGeneration || stewardRunnerRuntime.inflight?.kind === 'reset') {
    if (trigger === 'inbox') stewardRunnerRuntime.queue.push(...events);
    return stewardFail('steward.cancelled', '已开始新对话，这句没有送入新上下文');
  }
  const inflight = stewardRunnerRuntime.inflight;
  if (trigger === 'inbox' && (inflight || stewardUserWaiters.length)) {
    // 有在途回合,或有用户的话正排着队(槽位刚空、它还没醒过来认领):收件箱批次回排,不插队。
    stewardRunnerRuntime.queue.push(...events);
    return stewardFail('steward.busy', 'a steward turn is already in flight; the inbox batch was re-queued');
  }
  if (inflight || stewardUserWaiters.length) {
    // 无论取消与否都等在途那个收尾:管家会话同一时刻只能有一个回合在写它的正文。
    //
    // 117l D3(§11.9;用户第四轮走查第 6 条):修前这里是【一发】 Promise.race(15s),之后不复查
    // stewardRunnerRuntime.inflight —— 一个跑了 16 秒还在写正文的回合会被这条路径直接放行,于是
    // 第二句用户的话带着另一个回合同时开跑,两个回合抢同一份 session.messages(后写者赢),用户
    // 看到的就是「输出完了还说在忙上一件」和一条被吞掉的回复。
    // 修法:循环等到轮到自己,总上限 5 分钟。真等过才记一条审计。
    //
    // hunt2-steward ①:修前循环条件是「inflight 仍是【进门时看到的】那一个」—— 两句用户的话排在同一个
    // 在途回合后面时,它一收尾,先醒的那句同步认领了槽位,后醒的那句一看「已经不是我等的那个了」也冲了
    // 出去,两个回合同时开跑,后开的把先开的 superseded 掉(一句话被吞)。现在:
    //   · 每一圈都【重读】槽位,只要里面还有别人就接着等;
    //   · 排队的用户回合按到达先后排成一列(stewardUserWaiters),只有排头能认领 —— 用户说的两句话
    //     按他说的顺序答,不看谁的定时器先醒;
    //   · 槽位里若换成了一个收件箱回合(理论上上面的入口已拦住,兜底),照「用户永远优先」抢占它。
    // 退出循环之后到认领之间仍然没有 await。
    stewardUserWaiters.push(entry);
    const waitStartedAt = Date.now();
    let waitedFor = inflight ? inflight.kind : 'user';
    try {
      for (;;) {
        if (generation !== stewardRunnerRuntime.conversationGeneration) return stewardFail('steward.cancelled', '已开始新对话，排队消息已取消');
        const current = stewardRunnerRuntime.inflight;
        // Read the slot and the FIFO, then claim without another await.
        if (!current && stewardUserWaiters[0] === entry) break;
        const target = current || stewardUserWaiters[0];
        waitedFor = target.kind;
        if (current && current.kind === 'inbox' && !current.cancelled && !current.settled) {
          current.cancelled = 'preempted';
          stewardRunnerRuntime.queue.push(...(current.events || []));   // 事件不丢:重排到下一轮
          stewardAbortInflight(current);
          logEvent({ kind: 'steward_preempt', preempted: 'inbox', requeued: (current.events || []).length });
        }
        if (Date.now() - waitStartedAt >= STEWARD_USER_QUEUE_WAIT_MS) {
          logEvent({ kind: 'steward_user_turn_timeout', waitedMs: Date.now() - waitStartedAt, waitedFor });
          return stewardFail('steward.busy', `上一件还没写完(已经等了 ${Math.round((Date.now() - waitStartedAt) / 1000)} 秒),先看看它是不是卡住了`, { trigger, waitedMs: Date.now() - waitStartedAt });
        }
        await Promise.race([
          (target.promise || Promise.resolve()).catch(() => {}),
          new Promise(resolve => { const t = setTimeout(resolve, 200); if (t && t.unref) t.unref(); }),
        ]);
      }
    } finally {
      // 认领或超时都出列(同步,与下面的认领之间没有 await)。
      const at = stewardUserWaiters.indexOf(entry);
      if (at >= 0) stewardUserWaiters.splice(at, 1);
    }
    const waitedMs = Date.now() - waitStartedAt;
    // 「真等过」才记账:抢占一个收件箱回合通常是毫秒级,那不该在审计里刷屏。
    if (waitedMs > 0) logEvent({ kind: 'steward_user_turn_queued', waitedMs, waitedFor, trigger });
  }

  // The stop was pressed while this round was being prepared or its words stood in line: they get the answer that words get which come after the stop, and nothing begins.
  if (stewardRunnerRuntime.stopped) return trigger === 'user' ? runStewardTurn(input) : stewardFail('steward.cancelled', 'the steward was stopped before this round began');
  stewardRunnerRuntime.inflight = entry;   // 同步认领(与上面的 while 判定之间没有 await)
  try {
    const reply = await stewardRunClaimedTurn(trigger, opts, config, entry, controller, onEvent, events);
    if (reply && reply.ok === true) {
      stewardRunnerRuntime.worked += 1;
      stewardWorksAgain('model');
      if (events.some(evt => stewardRunnerRuntime.alone.has(evt))) stewardRunnerRuntime.alone.clear();   // 单独试的那一条这回成了:先前是模型什么都不收,不是它们的事
    }
    if (reply?.ok && (trigger === 'inbox' || entry.refusedStarts?.length)) await stewardNoteHandled((trigger === 'inbox' ? events : []).concat(entry.refusedStarts || []));   // 占着槽位写:下一个回合开始之前,盘上已经知道这一批处理过
    // 170-4:模型答上了(谁问的都算:用户、排着的事、到点的定时任务),等着的不必再等到点。
    if (reply && reply.ok === true && stewardRunnerRuntime.retryAt) { stewardRunnerRuntime.retryAt = 0; stewardScheduleInboxDrain(); }
    return reply;
  } finally {
    if (stewardRunnerRuntime.inflight === entry) stewardRunnerRuntime.inflight = null;
    finishEntry();
  }
}

// 123-N1 ①:本回合落盘的那条助手消息的 createdAt(回执带给前端当水位用,见 stewardRunClaimedTurn
// 里的调用点)。形状照抄同族的 stewardLastAssistantContent —— 同一条消息、同一个找法(从尾往前
// 找第一条 assistant),只是取的字段不同;读不到会话、没有助手消息、字段缺失都回空串,调用方据此
// 退到「对齐一发」的老路。代价是每回合多一次会话读:stewardLastAssistantContent 在 13p、本刀不碰
// 它(硬纪律的独占文件表),合并成一次读是主会话的活,登记为一笔小债。
async function stewardLastAssistantCreatedAt() {
  const session = await loadSession(STEWARD_SESSION_ID).catch(() => null);
  if (!session) return '';
  const messages = Array.isArray(session.messages) ? session.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === 'assistant') return String(messages[i].createdAt || '');
  }
  return '';
}

// 127 波 2-quater B2(45 号文 §2-quater.1 取证 6 / §2-quater.2「确定性回执」):管家回合里模型【直调】
// steward_decide 代批了一条永久豁免命令,修前回执(executed)只收自理行与结构化 actions —— 代批了,用户却
// 不一定知道(要看模型自己在 say 里提不提)。这里把本回合管家助手消息的 toolCalls 扫一遍:成功、且结果上
// 带 13l 的 exemptDelegation 标记的 steward_decide,每条补一行回执,与结构化 actions 那一行同形
// ({tool,label,args,result}),前端 appendActionReceipts 照常画成「已办:…」灰字、落盘的章也带着它。
// 纯函数与装载分开:合并规则(去重)单测可直接喂数组。
// 去重键 = interventionId:同一条待决只会被成功代批一次(第二次核心层回 already_terminal),
// 所以「executed 里已经有一行成功的代批」就不再补 —— 结构化 actions 与工具直调撞在同一条上时只留一行。
function stewardDelegationReceiptLabel(result, title) {
  const labels = (result && result.exemptDelegation && Array.isArray(result.exemptDelegation.labels))
    ? result.exemptDelegation.labels.map(stewardSanitizeText).filter(Boolean) : [];
  const kinds = labels.length ? `「${labels.join('」「')}」` : '';
  const where = title ? ` · 线程「${sessionTextPrefix(stewardSanitizeText(title), 24)}」` : '';   // 150 P1:落进管家历史,截断不切开敏感值
  return `代批${kinds}${where}`;
}
const STEWARD_HIMSELF_SAY = Object.freeze({ allow: '替你同意了一步', answer: '替你答了一个问题', folder: '换了文件夹' });
function stewardHimselfLabel(result, title) { return (STEWARD_HIMSELF_SAY[result.byHimself] || STEWARD_HIMSELF_SAY.allow) + (title ? ` · 线程「${sessionTextPrefix(stewardSanitizeText(title), 24)}」` : ''); }
function stewardMergeDelegationReceipts(executedRows, delegationToolCalls, titleOf) {
  const rows = Array.isArray(executedRows) ? executedRows : [];
  const delegatedId = row => {
    const r = row && row.result;
    if (row && r?.ok === true && r.byHimself) return `${r.byHimself} ${row.args?.interventionId || r.questionId || row.args?.sessionId || ''} ${row.args?.cwd || ''}`;   // 4.0: what he did by himself at 'free'
    if (!row || row.tool !== 'steward_decide' || !r || r.ok !== true || !r.exemptDelegation) return '';
    return String((row.args && row.args.interventionId) || '');
  };
  const seen = new Set(rows.map(delegatedId).filter(Boolean));
  const extra = [];
  for (const call of (Array.isArray(delegationToolCalls) ? delegationToolCalls : [])) {
    if (!call || String(call.name || '') !== 'steward_decide' && !call.result?.byHimself) continue;
    const args = (call.input && typeof call.input === 'object' && !Array.isArray(call.input)) ? call.input : {};
    const row = { tool: String(call.name), label: '', args, result: call.result };
    const id = delegatedId(row);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const sid = safeSessionId(args.missionId || args.sessionId);
    const title = typeof titleOf === 'function' ? titleOf(sid) : '';
    row.label = call.result.byHimself ? stewardHimselfLabel(call.result, title) : stewardDelegationReceiptLabel(call.result, title);
    if (title) row.about = sessionTextPrefix(stewardSanitizeText(title), 24);
    extra.push(row);
  }
  return extra;
}
async function stewardDelegationToolCalls(turnSeq, includeActions = false) {
  const want = Math.max(0, Number(turnSeq) || 0);
  if (!want) return [];
  const session = await loadSession(STEWARD_SESSION_ID).catch(() => null);
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  const out = [];
  for (const m of messages) {
    if (!m || m.role !== 'assistant' || Number(m.turnSeq) !== want || !Array.isArray(m.toolCalls)) continue;
    for (const call of m.toolCalls) {
      if (call && ((includeActions && STEWARD_ACTION_HOOKS[call.name]) ||
        (call.name === 'steward_decide' && call.result && call.result.ok === true && call.result.exemptDelegation))) out.push(call);   // byHimself (4.0) comes with includeActions
    }
  }
  return out;
}

// 170-6:同一回合里对清单上同一条写了两次(改对了日子、一条消息里两件事),回答下面只留最后那一行。
const stewardLastOfEntry = (row, i, rows) => { const same = one => one?.tool === 'steward_agreement' && one.result?.ok === true ? one.result.id : ''; return !same(row) || rows.findLastIndex(one => same(one) === same(row)) === i; };
// Failed turns have no structured answer to stamp. Only annotate this exact
// assistant turn. If it was never saved or has been undone, leave history alone.
// launched (4.0): every row of what he did in it, so that the page still shows them when it is opened again.
async function stewardKeepFailedRoute(seq, route, launched) {
  if (!Number.isSafeInteger(seq) || seq < 1) return;
  try {
    await mutateSession(STEWARD_SESSION_ID, fresh => {
      const answer = fresh.messages?.findLast(row => row?.role === 'assistant' && row.turnSeq === seq);
      if (!answer) return { abort: false };
      Object.assign(answer, route);
      if (launched.length) answer.stewardReceipts = launched;
      return { value: true };
    }, { writer: 'steward_failed_route' });
  } catch (error) { logEvent({ kind: 'steward_route_not_saved', code: String(error?.code || 'unavailable') }); }
}

// 117l D3:认领之后的回合本体。抽出来只为让「同步认领 -> try/finally 释放」这条纪律
// 一目了然:释放必须盖住【全部】退出路径 —— 含 stewardStampReply 之后那一段。修前它跑在
// inflight 已经清空之后,第二句用户的话于是能在正文还没盖章时插进来。
async function stewardRunClaimedTurn(trigger, opts, config, entry, controller, onEvent, events) {
  const ensured = await ensureStewardSession(config);
  if (!ensured.ok) {
    if (trigger === 'inbox') stewardRequeueFailedInboxBatch(events, 'engine_unavailable');
    return stewardFail(ensured.error, ensured.message || 'steward engine is unsupported', { engine: ensured.engine, params: ensured.params });
  }
  const session = ensured.session;
  // 116-2b:自理动作【先于模型】跑。它是确定性处置(见 stewardSelfServeInbox 的头注),结果作为
  // 收件箱事件的补充信息进回合层 —— 模型只需要说,不必再决定。用户回合不走这里:用户就在跟前,
  // 他这一句话本身就是指令,轮不到管家替他主动做什么(§3.3「没在说话时才叫主动」)。
  const selfServe = trigger === 'inbox' && events.length
    ? await stewardSelfServeInbox(events, session, config)
    : { executed: [], notes: [] };
  const round = trigger === 'inbox' && events.length > 0 && !selfServe.executed.length && events.every(stewardIsRound);   // 只是定时巡检的回报:没话说就可以不说(170-8)
  const message = trigger === 'inbox' ? await stewardInboxMessage(events, config, selfServe.notes, round) : String(opts.message == null ? '' : opts.message);
  if (!message.trim()) return stewardFail('invalid_request', 'message is required');
  if (trigger === 'inbox' && stewardRightsLevel(config) === 'free') entry.heard = await stewardThreadsOutside(events.map(evt => safeSessionId(evt?.sessionId)));   // 4.0 (13j stewardTurnHeardOutside)

  // 170-7:只有你说话才算你在。收件箱回合和定时巡检不算 —— 修前它们也算,于是只要巡检还在跑,你就「一直没离开」。
  if (trigger === 'user') await stewardPersonActs(config);
  const countedAt = Date.now(), seqBefore = Math.max(0, Number(session.turnSeq) || 0), inboxSeqs = events.map(e => Number(e && e.inboxSeq) || 0).slice(0, STEWARD_INBOX_EVENTS_PER_TURN);
  if (trigger !== 'user') stewardRunnerRuntime.turns.push(countedAt);

  // The runner owns this receipt. A model cannot add one by writing it into its reply.
  const switches = [];
  const noteSwitch = evt => {
    if (evt?.type !== 'failover' || evt.scope !== 'steward' || switches.length >= 8) return;
    const label = id => stewardSanitizeText(config.providers?.find(p => p.id === id)?.label || id).slice(0, 120);
    const protocol = value => ['responses', 'chat', 'anthropic'].includes(value) ? value : '';
    switches.push({ from: label(evt.from), to: label(evt.to), providerId: String(evt.to).slice(0, 120), model: stewardSanitizeText(evt.model).slice(0, 160),
      fromProtocol: protocol(evt.fromProtocol), protocol: protocol(evt.protocol), status: Number(evt.status) || 0,
      ...(['refused', 'credit'].includes(evt.reason) ? { reason: evt.reason } : {}) });
  };
  const run = (async () => {
    try {
      return await runSessionTurn({
        sessionId: session.id,
        message,
        // 133e:用户在管家输入框里附的文件(只有 trigger:'user' 才可能有;收件箱回合没有)
        attachments: (trigger === 'user' && Array.isArray(opts.attachments)) ? opts.attachments : [],
        cwd: session.cwd,
        source: 'steward',
        engineRoute: ensured.route,
        // 收件箱回合的这条 user 消息【不是用户本人说的话】:origin 随会话正文落盘,
        // steward_memory_write 的来源校验据此确定性拒绝它(13l stewardSourceUserTexts)。
        messageMeta: trigger === 'inbox' ? { origin: 'inbox', inboxSeqs } : entry.spoken ? { spoken: true } : null,
        requestMeta: { steward: true, trigger },
        onEvent: evt => { if (entry.cancelled) stewardAbortInflight(entry); noteSwitch(evt); onEvent(evt); },   // stopped before the round was registered: its first event comes before the model is asked
        signal: controller ? controller.signal : null,
      });
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
  })();
  entry.run = run;
  const turn = await run;
  // 127 波 2-quater B2:回合里工具直调的代批(见 stewardMergeDelegationReceipts 头注)在三条出口【之前】取出来 ——
  // 回合被抢占 / 失败时,已经落定的代批照样是真的发生了,回执不能跟着回合一起丢。取不到回合号(回合整个抛出)
  // 就是空表。没有代批时三条出口的信封与修前逐字节相同。
  const turnToolCalls = await stewardDelegationToolCalls(turn && turn.turnSeq, true);
  // 设置直调也须出现在可见回执和历史章里，不能只留在折叠的工具轨迹中。
  const settingReceipts = turnToolCalls.filter(call => call.name === 'steward_config_set' && call.result?.error !== 'propose_required')
    .map(call => ({ tool: call.name, args: call.input?.privacy ? { privacy: true } : call.input || {}, label: STEWARD_TOOL_LABELS[call.name],
      result: call.result?.status === 'pending' && turn?.privacySettings ? { ...turn.privacySettings,
        receipt: { kind: 'settings', object: 'ruyi', changes: [{ key: 'privacyModeV1', value: turn.privacySettings.mode, scope: 'application', effective: 'next_turn' }] } } : call.result }))
    // 170-6:说好的事记下了、改了日子、收掉了哪一条,回答下面有一行。他整条消息就是「某线程可以动了」的,管家没收也由程序收(撤回了的不收)。
    .concat(turnToolCalls.filter(call => call.name === 'steward_agreement' && call.result?.ok === true && !call.result.unchanged).map(call => ({ tool: call.name, args: {}, label: STEWARD_TOOL_LABELS[call.name], result: call.result })),
      entry.cancelled ? [] : await StewardHooks.agreementsHeard?.({ session, sessionId: session.id, turnSeq: Number(turn?.turnSeq) || 0, config, trigger, said: message }, config).catch(() => []) || [])
    .filter(stewardLastOfEntry);
  const delegationCalls = turnToolCalls.filter(call => call.result?.ok === true && (call.name === 'steward_decide' && call.result.exemptDelegation || call.result.byHimself));
  const delegationTitles = new Map();
  for (const call of delegationCalls) {
    const sid = safeSessionId(call && call.input && (call.input.missionId || call.input.sessionId));
    if (!sid || delegationTitles.has(sid)) continue;
    const delegatedHead = await stewardReadSessionHead(sid).catch(() => null);
    delegationTitles.set(sid, delegatedHead ? String(delegatedHead.title || '') : '');
  }
  const delegationTitleOf = sid => delegationTitles.get(sid) || '';
  const directReceipts = turnToolCalls.map(call => ({ tool: call.name, args: call.input || {}, result: call.result }));
  // 直调创建也需要可导航的回执。只投影实际创建的线程，不把委托原文再写进摘要。
  const launched = new Map();
  for (const { tool, result } of directReceipts) {
    if ((tool === 'steward_thread_new' || tool === 'steward_quick_ask') && result?.sessionId
        && (result.ok === true || result.reason === 'launch_unconfirmed')) {
      const { ok, sessionId, missionId, kind, reason, created, error, undoRef, engine, tier, dispatch } = result;
      launched.set(sessionId, { tool, label: stewardActLabel(tool, {}), result: { ok, sessionId, missionId, kind, reason, created, error, undoRef, engine, tier, dispatch } });
    }
  }

  // A stop can come after context has crossed services or another thread has been opened.
  // Keep that receipt on this exact turn, just as for a failed final request.
  const interruptedRoute = async () => {
    const route = { providerId: switches.at(-1)?.providerId || ensured.route.providerId, ...(switches.length ? { switches } : {}) };
    const rows = await stewardNameThreads(selfServe.executed.concat(settingReceipts, stewardMergeDelegationReceipts(selfServe.executed, delegationCalls, delegationTitleOf), await stewardToldRows(turnToolCalls)));
    const actions = rows.concat(await stewardNameThreads([...launched.values()]));
    if (switches.length || actions.length) await stewardKeepFailedRoute(turn?.turnSeq, route, actions);
    return { route, actions };
  };
  if (entry.cancelled) {
    logEvent({ kind: 'steward_turn_cancelled', reason: entry.cancelled, trigger });
    // Stopped before the round had begun: these words stand nowhere yet. They get the answer that words get which come after the stop, and with it the page keeps them.
    const stored = trigger !== 'user' || ((await loadSession(STEWARD_SESSION_ID).catch(() => null))?.messages || []).some(m => m && m.role === 'user' && Number(m.turnSeq) > seqBefore);
    const circuit = stored ? null : await stewardCircuitCheck(config, trigger);
    if (circuit) return stewardCircuitReply(circuit, trigger);
    const { route, actions } = await interruptedRoute();
    return stewardFail('steward.cancelled', `steward turn cancelled: ${entry.cancelled}`, { trigger, ...route, ...(actions.length ? { actions } : {}) });
  }

  // 回合本身失败(端点不通/被停/装载抛错)时【不能】去读「最后一条助手消息」—— 那是【上一个】回合
  // 的话,拿它当本回合的回答就是把旧答复冒充成新答复。如实回一条稳定信封,say 留给界面说人话。
  // hunt2-steward ③:成败还要看【内层】 result.ok(与 10 写成败账同一口径)——
  // 端点回 HTTP 500 时 runSessionTurn 外层照样 ok:true(「这次调用完成了」),修前据此把一个失败回合
  // 当成功解析,say 为空、收件箱那一批事件已经从队列里拿走,就此蒸发。
  const turnInner = (turn && turn.result && typeof turn.result === 'object') ? turn.result : null;
  if (turn && (turn.ok === false || (turnInner && turnInner.ok === false))) {
    let aside = null;
    const detail = String(turn.error || (turnInner && (turnInner.error || turnInner.errorClass)) || '').slice(0, 300);
    logEvent({ kind: 'steward_turn_failed', trigger, error: detail });
    if (trigger === 'inbox') {
      const errorClass = String((turnInner && turnInner.errorClass) || '');
      aside = stewardRequeueFailedInboxBatch(events, errorClass || 'turn_failed', turn.stopped ? '' : stewardRefusal(errorClass, detail));
      // 170-4:什么都没做成的一次尝试不留在对话里,也不占每小时次数 —— 模型断线一夜,修前每次重试都多写一条通知加一条报错,还把小时上限吃光。
      // 自理动作已经发出去的那一次照旧留下、照旧算:它写着管家替用户做过什么。用户自己说的话不走这里,失败了照样看得见。
      if (!launched.size && !selfServe.executed.some(row => row && row.acted) && await stewardForgetAttempt(inboxSeqs, seqBefore)) {
        const at = stewardRunnerRuntime.turns.lastIndexOf(countedAt);
        if (at >= 0) stewardRunnerRuntime.turns.splice(at, 1);
      }
      if (aside && !await stewardSetAside(aside, config)) aside = null;
    }
    // 自理动作已经真的发生了,回合失败不能把它们吞掉 —— 如实带回去(界面与 /api/steward/state 都能看到)。
    const { route, actions } = await interruptedRoute();
    return stewardFail('steward.turn_failed', detail || 'the steward turn did not complete', { trigger, ...route,
      ...(turnInner?.errorClass ? { errorClass: String(turnInner.errorClass) } : {}), stopped: !!turn.stopped, ...(aside ? { setAside: true } : {}), actions });
  }
  // 170-3:回合成了,这一批就算处理过。用户的话这时到了只等下面把动作做完,不再把同一批排回去做第二遍。
  entry.settled = true;
  const finalText = await stewardLastAssistantContent();
  // 123-N1 ①(34 号文;用户 2026-09-13 真机走查「同一段对话出现两遍」):回执带上【本回合落盘的
  // 那条助手消息的 createdAt】。前端 finishReply 拿它推 appendSince 的水位 —— 修前水位只在
  // 「进壳画历史」那一处推高,用户自己发的回合直接上屏、从不推水位,于是下一条收件箱回合到达时
  // 壳层按旧水位重拉增量,把屏上已有的回合又画了一遍。
  // 取的是【同一条消息】的字段:stewardStampReply 盖章盖在「最后一条助手消息」上,这里读的也是
  // 它(盖章只写 .steward,不动 createdAt,所以先读后盖、先盖后读拿到的是同一个值)。用户那条消息
  // 的 createdAt 更早,水位推到助手这条即把两条一起盖住。
  const stampedAt = await stewardLastAssistantCreatedAt();
  let parsedReply = stewardParseReply(finalText, config.locale);
  // 135:整段解析失败时退到【最后一段文字】再解析一次(见 13p stewardLastAssistantFinalSegment 头注)——
  // 工具调用之前那些边做边说的过程话不再和答复一起上屏。没有多段就是同一个结果,不另起一套兜底。
  if (!parsedReply.parsed) {
    const finalSegment = await stewardLastAssistantFinalSegment();
    if (finalSegment.trim()) parsedReply = stewardParseReply(finalSegment, config.locale);
  }
  // 123-P1 ①(38 号文;用户 2026-09-14 真机取证):契约不完整 —— 模型没给必填的 why(判据与理由见
  // 13o stewardParseReply 那一段头注)。这里做两件事:记一条审计(trigger / 模型给了哪些键 / say
  // 有多长,正文一个字不进日志),以及往下把旗子带进回执与落盘的章 —— 前端据此在这条回复下面画
  // 一句灰字系统回执,明说「这一轮它没有执行任何动作」。
  // **诚实优先,不重试**:在同一回合里用一条纠正提示重跑一次模型这个方案评估过,不做 ——
  // 它必然动到回合语义的四处:① 第二发 runSessionTurn 会往管家会话里【真的】写一条 user 消息
  // (纠正提示)和第二条 assistant 消息,对话流回放时那条纠正提示会当成用户气泡上屏;
  // ② stewardRunnerRuntime.turns 与用量台账要么漏记(一次模型调用逃过每小时熔断)、
  // 要么多记(用户看到「一句话花了两个回合」);③ 抢占:重试把 inflight 的占用窗口拉长一倍,
  // 用户回合抢占一个收件箱回合的时序随之改变(controller 只有一个,abort 落在哪一发也要重新定义);
  // ④ stewardLastAssistantCreatedAt / turnSeq 取的是「最后一条助手消息」,重试后它指向第二发。
  // 派单稿的原话是「如果会动到回合循环、预算、熔断或抢占的语义,就不做」—— 四条全中,故登记为
  // 后续(要做得先给重试一条【不写会话正文】的旁路通道,那是 09-workflow 的地界)。
  if (parsedReply.contractIncomplete === true) {
    logEvent({
      kind: 'steward_contract_incomplete',
      trigger,
      keys: Array.isArray(parsedReply.contractKeys) ? parsedReply.contractKeys : [],
      sayChars: String(parsedReply.say || '').length,
    });
  }
  // 170-8:say 空着,话却写在对象外面(「合同那条报错了……」后面跟一份空回答):照那些话说,不当成没话说。
  const english = String(config.locale || '').startsWith('en');
  const unsaid = parsedReply.parsed && !parsedReply.say.trim() ? stewardUnsaid(finalText, (await stewardLastAssistantFinalSegment()) || finalText, english) : null;
  if (unsaid) parsedReply.say = stewardTrimSayAtSentence(unsaid.words, STEWARD_SAY_CEILING);
  // 自理动作排在模型 actions 【前面】:它们先发生,steward_reply.actions 的顺序就该是事情发生的
  // 顺序。两者同形,故 stewardDowngradeActions 一视同仁 —— 自理侧被闸门拦下的行(propose_required)
  // 与模型侧被 13g 拦下的行走同一条降级路径,变成一个按钮。
  // 116-3 P2-11:自理侧【真的动过】的目标带进 actions 侧,两边合起来数同一个 3 —— 不是各数各的。
  const selfServeTargets = selfServe.executed.filter(row => row && row.acted === true).map(row => row.sessionId);
  // 3.0 收口走查(第四波):actions 是【这一回合】的动作,闸门与配额 / 污点按回合序号取键(13j stewardTaintKeyOf → providerTurnQuotaKey)。
  // 修前传的是回合开始前 ensureStewardSession 装载的那份会话对象,turnSeq 还停在上一回合 —— 同一回合里读过网页打下的污点(键 t N)
  // 在这里查成 t(N-1):查不到本回合的,反而可能查到上一回合的。按本回合的序号给一份浅拷贝(只用作 ctx,不落盘)。
  const actionSession = (turn && Number(turn.turnSeq) > 0) ? { ...session, turnSeq: Number(turn.turnSeq) } : session;
  const actionRows = parsedReply.actions.length
    ? await stewardExecuteActions(parsedReply.actions, actionSession, config, trigger, selfServeTargets, directReceipts)
    : [];
  // 127 波 2-quater B2:回合里工具直调的代批补进回执(上面已取出)。顺序按事情发生的先后:自理(模型之前)→
  // 回合里的工具调用 → 回合结束后执行的结构化 actions。没有代批时 delegationRows 为空,executed 与修前逐元素相同。
  const delegationRows = stewardMergeDelegationReceipts(selfServe.executed.concat(actionRows), delegationCalls, delegationTitleOf);
  const executed = (await stewardNameThreads(selfServe.executed.concat(settingReceipts, delegationRows, [...launched.values()]))).concat(await stewardToldRows(turnToolCalls, parsedReply.acts, actionRows), await stewardNameThreads(actionRows)).filter(stewardLastOfEntry);   // told rows: 4.0, 13p
  // Direct tool calls happen before the final JSON reply too. Their receipts
  // must invalidate duplicate buttons just like the structured actions do.
  // 来安排到点任务的回合:那条任务由调度器起跑,屏上不留「立即运行 / 开线程」的按钮,按了就是第二遍。
  const due = events.some(evt => evt?.payload?.notice === 'dispatch');
  const offered = stewardDowngradeActions(executed, parsedReply.acts, directReceipts, config).filter(act => !(due && ['steward_schedule_run_now', 'steward_thread_new', 'steward_thread_continue', 'steward_quick_ask'].includes(act.tool)));
  const acts = await stewardAlignActs(await stewardReplaceDeadDecideActs(await (StewardHooks.agreementActs?.(offered) ?? offered), session, config, actionSession, trigger));
  // 确认面板是给人看的:会话编号换成任务标题(按钮执行的 args 不动)。要放行的命令原文一个字都不换。
  for (const act of acts) if (act.confirmItems && act.confirm !== 'decide') act.confirmItems = await Promise.all(act.confirmItems.map(line => stewardHumanizeSay(line)));
  // 117l D5:say/why 在【这里】过一遍人话化 —— 于是 steward_reply 帧、落盘的 meta、/api/steward/state
  // 的 lastReply 三处拿到的是【同一份】文字(修前 ※ 里满是 sess_/question_)。acts/actions 不动。
  const say = stewardSayWithoutButtons(await stewardHumanizeSay(parsedReply.say), acts, english, parsedReply.droppedActs) + stewardFailedActionNote(actionRows, english);
  const why = stewardPlainStates(await stewardHumanizeSay(parsedReply.why));
  const reply = {
    trigger,
    say,
    why,
    acts,
    actions: executed,
    ...(switches.length ? { switches } : {}),
    parsed: parsedReply.parsed,
    turnSeq: Number(turn && turn.turnSeq) || 0,
    sessionId: session.id,
    // 123-N1 ①:落盘时刻(ISO 8601 定长 UTC 串,与 GET /api/sessions/steward?since= 同一把尺)。
    // 读不到就不下发这个键 —— 前端缺省时自己走「对齐一发」的退路,老回执逐字节不变。
    ...(stampedAt ? { createdAt: stampedAt } : {}),
    // 123-P1 ①:【缺省不写】。老回合的落盘章里读不到这个键即为 false,前端 `=== true` 判定,
    // 一份历史都不用迁移。
    ...(parsedReply.contractIncomplete === true ? { contractIncomplete: true } : {}),
    circuit: null,
  };
  // 117s-H4:落盘的回执带来源(对象);reply.trigger(内存态 lastReply 与 steward_reply 帧)仍是字符串。
  const outside = [...new Set([...stewardTurnTaintedBy({ session: actionSession, trigger }), ...stewardTurnHeardNow({ session: actionSession, trigger })])];   // heard (4.0) is marked at 'free' only
  const stamp = {
    say: reply.say, why: reply.why, acts: reply.acts, actions: reply.actions, parsed: reply.parsed,
    ...(switches.length ? { switches } : {}),
    // 123-P1 ①:落盘的章也带这一面 —— 回放那条路(前端 renderHistorySince)只看得到这份章,
    // live 与刷新之后看到的必须是同一句话。同样缺省不写。
    ...(reply.contractIncomplete === true ? { contractIncomplete: true } : {}),
    ...(outside.length ? { taintedBy: outside } : {}),   // 这几枚按钮以后按下去、或用户接着说「好」,标记还跟得上
    trigger: await stewardTriggerStamp(trigger, events).catch(() => ({ kind: trigger })),
  };
  const nothing = round && unsaid?.empty && !reply.contractIncomplete && !acts.length && !stewardRowsActed(executed);
  await stewardStampReply(stamp, trigger !== 'inbox' || say.trim() ? null : (fresh, answer) => {
    delete stamp.quiet; stamp.say = say;
    if (nothing && stewardFoldQuietRound(fresh, answer, inboxSeqs, config)) stamp.quiet = inboxSeqs.length;   // 这一批是几次巡检,页面照着加
    else if (!acts.length && !executed.length) stamp.say = stewardSilentWords(answer, why, english);
  });
  reply.say = stamp.say;
  // 121-K2a(§6.1 第 3 条):管家刚说完一句并落了盘。**正文不进事件**(§6.1 红线;避免双写)——
  // 前端收到这一帧再去拉一次消息面,拉到的与落盘的是同一份。
  RUYI_EVENTS.emit('steward.say', { turnSeq: reply.turnSeq, trigger: String(trigger || '') });
  // 128f-⑪(Brief §4.2 第 7 条前半;用户拍板 A「立刻通知你,请求挂 600 秒等你处理」):这一回合看过的权限请求,
  // 回合结束时还挂着 = 管家没替你批、留给你了。真模型实测管家常常【不调】steward_decide、只说一句「留在那儿等你过目」
  // (45 号文 §9.6.5 (b)),所以判据是「还挂着」,不是「调了拒」。每条请求只报一次;窗口已经过了的不报。
  if (trigger === 'inbox') {
    const nudges = [];
    for (const evt of events) {
      const payload = (evt && evt.payload && typeof evt.payload === 'object') ? evt.payload : {};
      if (!evt || evt.kind !== 'needs_you' || payload.interventionType !== 'permission') continue;
      const interventionId = String(payload.interventionId || '');
      const pending = interventionId ? pendingPermissions.get(interventionId) : null;
      if (!pending || stewardDeferredNotified.has(interventionId)) continue;
      if (Number(pending.deadlineAt) && Number(pending.deadlineAt) <= Date.now()) continue;
      // 只报管家【经手】的线程(13k stewardMediatesPermissions;2026-10 起含用户自己开、按智能自动在跑的):
      // 不归管家处理的线程,那条请求的通知是收件箱 needs_you 自己那一路;用户此刻正看着那道请求,也不报(它是当面弹着的)。
      const sid = String(evt.sessionId || '');
      const head = await stewardReadSessionHead(sid).catch(() => null);
      if (!stewardMediatesPermissions(sid, config, head)) continue;
      // 2026-10 追问:这一回合管家对它【一个态都没表】—— 没调 steward_decide(13l 记着,被工具挡回也算表过态),
      // 也没把它做成按钮交给用户 —— 就先不报「留给你」,把它带一个 nudge 标记排回队头,让下一回合专门表态
      // (13p 给这种行加一句点名要求)。每条最多追问一次:追问那一回合还不表态,照旧报「留给你」。
      const proposed = acts.some(act => act && act.tool === 'steward_decide' && act.args && String(act.args.interventionId || '') === interventionId);
      if (stewardRight('allow', stewardRightsLevel(config)) !== 'ask' && !proposed && !stewardDecideAttempted(interventionId) && !stewardDecideNudged.has(interventionId)) {
        stewardDecideNudged.add(interventionId);
        if (stewardDecideNudged.size > 512) stewardDecideNudged.delete(stewardDecideNudged.values().next().value);
        nudges.push({ ...evt, payload: { ...payload, nudge: true } });
        continue;
      }
      stewardDeferredNotified.add(interventionId);
      if (stewardDeferredNotified.size > 512) stewardDeferredNotified.delete(stewardDeferredNotified.values().next().value);
      RUYI_EVENTS.emit('steward.deferred', {
        sessionId: String(evt.sessionId || ''),
        interventionId,
        ask: String(payload.summary || payload.ask || ''),
        // 不限时的请求没有截止时刻:给空串,前端就说「留给你」而不是「还等你 35000 分钟」。
        deadlineAt: promptDeadlineIsReal(pending.deadlineAt) ? new Date(Number(pending.deadlineAt)).toISOString() : '',
      });
    }
    // 追问排回队头:收件箱排空器在本回合结束后自己接着排(权限待决走 1 s 去抖,见 stewardInboxDebounceMs)。
    if (nudges.length && !stewardRunnerRuntime.stopped) {
      stewardRunnerRuntime.queue.unshift(...nudges);
      logEvent({ kind: 'steward_decide_nudge', count: nudges.length });
    }
  }

  // 无进展熔断的计数:只看收件箱回合(用户回合永远清零 —— 用户说话就是进展)。
  if (trigger === 'inbox') {
    // 安排一次到点的定时任务就是进展(它走工具直调,不在 acts / executed 里)。
    if (!acts.length && !stewardRowsActed(executed) && !events.some(evt => evt && evt.payload && evt.payload.notice === 'dispatch')) stewardRunnerRuntime.noProgress += 1;
    else stewardRunnerRuntime.noProgress = 0;
  } else {
    stewardRunnerRuntime.noProgress = 0;
    // 116-3 P1-10:用户回合收尾时顺带把积压的收件箱事件排上 —— 用户说话解除退避,却不带走队列里
    // 那些没人处理的事件,是修前那个「积压永久停滞」的另一半。
    stewardScheduleInboxDrain();
  }
  // 116-2e(§11.1 第 2 项「速查线程自动收工」):速查线程的 done 事件【已经进过这一回合】之后才
  // 收工 —— 顺序不能反。先收工的话总览与搜索里就没这条了,管家转述答案时会发现自己刚读到的那条
  // 线程凭空消失。收工只写会话头上的 stewardQuick.closedAt,不动正文、不进事项、不改执行语义。
  if (trigger === 'inbox' && typeof StewardHooks.quickClose === 'function') {
    for (const evt of events) {
      if (!evt || evt.kind !== 'done') continue;
      if (!(evt.payload && evt.payload.quick === true)) continue;
      try { await StewardHooks.quickClose(evt.sessionId); } catch { /* 旁路:收工失败不影响这一回合 */ }
    }
  }
  stewardRunnerRuntime.lastReply = { ...reply, at: nowIso() };
  return { ok: true, ...reply, ...(turnInner && turnInner.incompleteReason ? { incompleteReason: String(turnInner.incompleteReason) } : {}) };   // 没有完整的回答(09 providerTurnIncompleteReason):到点自己看的那一种不能记成看过了(13t)
}

// 这个工具只是看,看几遍都一样。不能照搬「只读免问」那一档(07):叫用户一声(steward_notify)也在那一档里,可它已经响过了。
// 13g 的回执清单就是「做了要记账的那些」,两份对着用;提议改一批线程的那个只摆出一张卡,重来就是第二张。
function stewardOnlyLooks(name) {
  return name === 'steward_memory_search' || (nativeToolTier(name) === 'read' && !STEWARD_DECISION_TOOLS.has(name) && name !== 'steward_threads_batch_propose');
}
// 用户说过先别动的线程,工作台把这一步挡下了(13o1 stewardHoldStops):什么都没有发生,照他的话办了,也不算「哪一步没成」。
const stewardHeldBack = call => call?.result?.reason === 'agreed_hold';
// 清单这一刻读不出来,工作台也挡下了:同样什么都没有发生,可谁也不知道那条线程能不能动 —— 不能当成照他的话办了,也不算没事的一轮。
const stewardKeptOff = call => stewardHeldBack(call) || call?.result?.reason === 'agreed_unread';
// 「说好的事」里本来就有这一条,又记了一遍,或者早就收掉了:清单没有动,页面上也不写一行。
const stewardWroteNothing = call => call?.name === 'steward_agreement' && call.result?.unchanged === true;
// 这条回答用过的工具每一个都只是看(或者被挡下了、什么都没改),也没有派出助手。
const stewardOnlyLooked = m => !(m.nativeAgents && m.nativeAgents.length) && !turnEffectsApplied(m.turnSummary) && (m.toolCalls || []).every(call => stewardOnlyLooks(String(call && call.name)) || stewardKeptOff(call) || stewardWroteNothing(call));
const stewardNoticeAt = (history, inboxSeqs) => { const key = JSON.stringify(inboxSeqs); return history.findLastIndex(row => row && row.role === 'user' && row.meta && row.meta.origin === 'inbox' && JSON.stringify(row.meta.inboxSeqs) === key); };
// 170-8:一次定时巡检没有动作、没有提议、没对用户说话,查看也都成了 —— 发给模型的历史里不留通知、查看和回答,只留一行;连着几次还是那一行,次数加上去(同时到点的几条任务并成一批来,就是几次)。
// 只动历史的末尾:前面的一字不变,服务商的缓存照用,工具调用和结果也总是一对一对地走。对话(messages)里原样都在。
// 用户的话、别的通知夹在中间就从新的一行数起。拿不准(中途有别的消息进来、哪一步没成)就回 false,整轮照旧留着。
// 历史里已经没有那条通知(这一轮里压缩过,进了摘要):照样是没事的一轮,历史不动。
function stewardFoldQuietRound(fresh, answer, inboxSeqs, config) {
  if (!stewardOnlyLooked(answer) || !(answer.toolCalls || []).every(call => call.result && (call.result.ok === true || stewardHeldBack(call)))) return false;
  const history = Array.isArray(fresh.providerHistory) ? fresh.providerHistory : [], from = stewardNoticeAt(history, inboxSeqs);
  if (from < 0) return true;
  if (!history.slice(from + 1).every(row => row && (row.role === 'assistant' || row.role === 'tool'))) return false;
  const now = Date.now(), before = history[from - 1]?.role === 'assistant' ? history[from - 2]?.meta?.quiet : null, quiet = { rounds: (before ? before.rounds : 0) + inboxSeqs.length, since: before ? before.since : now }, at = ms => localTurnTimeParts(ms).stamp;
  fresh.providerHistory = history.slice(0, before ? from - 2 : from).concat(
    { role: 'user', content: getPromptPack(config.locale).steward.quietRounds({ rounds: quiet.rounds, from: at(quiet.since), to: at(now) }), meta: { origin: 'inbox', quiet } },
    { role: 'assistant', content: JSON.stringify({ say: '', why: '', acts: [], actions: [] }) });
  return true;
}
// 管家没写 say,可又不是「没事」:页面上不能是一条空白。写了依据就拿依据说;有一步没成也说出来;都没有才说没写话。
function stewardSilentWords(answer, why, english) {
  const calls = answer.toolCalls || [], failed = [...new Set(calls.filter(call => call.result && call.result.ok === false && !stewardHeldBack(call)).map(call => String(call.name)))].slice(0, 3).join(english ? ', ' : '、');
  const told = [why.trim() && why, failed && stewardPlainToolNames(english ? `Something did not work while I looked: ${failed}.` : `看的时候有一步没成功：${failed}。`),
    calls.some(stewardHeldBack) && (english ? 'There is a thread that you said to leave alone. I have not touched it.' : '有一条线程你说过先别动，我没有动它。')].filter(Boolean).join('\n\n');
  return told || (english ? 'I wrote nothing this time. What I did is in the action log.' : '这次没有写话。做过什么，看行动流水。');
}
// 把一次没做成的收件箱尝试从对话里收回去:那条通知、它后面的报错,以及发给模型的历史里从那条通知起的部分。回 true = 对话里没有它了
// (收回来了,或者它根本没写进去)。它用过的工具必须【每一个】都只是看,否则一个字不动 —— 不问那一次成没成:新开线程说「没确认」时线程已经在了,
// 收走这句「别再开一条」,下一次就会再开一条。中途压缩过的不必管:摘要是真的做过,留着。
// 认它靠三样:对话里最后一条 user 消息、是收件箱的、号码和条目都对得上;认不出来就当没写进去,不去猜。
async function stewardForgetAttempt(inboxSeqs, seqBefore) {
  try {
    const written = await mutateSession(STEWARD_SESSION_ID, fresh => {
      const messages = Array.isArray(fresh.messages) ? fresh.messages : [], history = Array.isArray(fresh.providerHistory) ? fresh.providerHistory : [];
      const at = messages.findLastIndex(m => m && m.role === 'user');
      if (at < 0 || stewardNoticeAt(messages, inboxSeqs) !== at || !(Number(messages[at].turnSeq) > seqBefore)) return { abort: 'not_written' };
      const after = messages.slice(at + 1).filter(m => m && m.role === 'assistant');
      if (!after.every(stewardOnlyLooked)) return { abort: 'acted' };
      const from = stewardNoticeAt(history, inboxSeqs);
      if (from < 0) return { abort: 'history_changed' };
      const goes = (m, i) => i === at || (i > at && m && (m.role === 'assistant' || m.source === 'stderr'));
      const cursor = Number.isInteger(fresh.providerHistoryCursor) ? fresh.providerHistoryCursor : messages.length;
      fresh.providerHistoryCursor = messages.filter((m, i) => i < cursor && !goes(m, i)).length;
      fresh.messages = messages.filter((m, i) => !goes(m, i));
      fresh.providerHistory = history.slice(0, from);
      const said = fresh.messages.findLast(m => m && m.role === 'assistant');
      fresh.summary = said ? sessionAutoSummary(said.content || '') : '';
      return undefined;
    }, { writer: 'steward_failed_attempt', saveOpts: { shrinkBody: true } });
    return Boolean(written && (written.ok || written.value === 'not_written' || written.missing));
  } catch (error) {
    logEvent({ kind: 'steward_attempt_kept', code: String((error && error.code) || (error && error.message) || '').slice(0, 100) });
    return false;                                            // 收不回来就照旧留着,也照旧算一次
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 收件箱驱动:116b 每轮写完箱子调 onInboxBatch,这里做 5 秒去抖后起一个收件箱回合。
// ────────────────────────────────────────────────────────────────────────────
// hunt2-steward ③:收件箱回合失败(端点不通 / 引擎不可用)时这一批事件回到队列【头部】,下一次排空
// 先处理它们。失败按指数退避，不再因端点暂时不可用三次就丢掉监工机会。170-4:最长从一分钟放宽到十分钟(2 秒、4 秒……512 秒、600 秒)——
// 失败不再占每小时次数,防止空转就靠它。
const stewardInboxRetryCounts = new WeakMap();
const STEWARD_RETRY_MAX_MS = 600000;
// 回:该放到一边的那一条(见下面 stewardNoteRefusal),它没有排回队里;平时是 null。
function stewardRequeueFailedInboxBatch(events, reason, refusal = '') {
  if (stewardRunnerRuntime.stopped) return null;
  const list = (Array.isArray(events) ? events : []).filter(evt => evt && typeof evt === 'object');
  for (const evt of list) stewardInboxRetryCounts.set(evt, (stewardInboxRetryCounts.get(evt) || 0) + 1);
  const aside = refusal ? stewardNoteRefusal(list, refusal === 'sure') : null;
  const keep = list.filter(evt => evt !== aside && !stewardRunnerRuntime.queue.includes(evt));
  // 单独试过、没成的那一条排到最后,别的先走;其余照旧回到队头。
  if (keep.length) stewardRunnerRuntime.queue[stewardRunnerRuntime.alone.has(keep[0]) ? 'push' : 'unshift'](...keep);
  // 排回去了就算交代完:回合收尾还要读写一次对话(收回那次尝试),用户的话正好这时到了,修前会把同一批再排一遍 —— 三十条变六十条,讲两次。
  const { inflight } = stewardRunnerRuntime;
  if (inflight && inflight.events === events) inflight.settled = true;
  stewardRunnerRuntime.inboxStuck = true;
  stewardRunnerRuntime.failedBy = refusal ? 'refused' : String(reason || '');
  if (!['cancelled', 'interrupted', 'desktop_stopped', 'person_took_over'].includes(String(reason))) stewardStandsStill('model', stewardRunnerRuntime.failedBy);   // 170-9:从第一次没成算起
  logEvent({ kind: 'steward_inbox_requeued', reason: String(reason || ''), requeued: keep.length, dropped: 0 });
  return aside;
}
// ── 模型不接受某一条的时候 ──
// 一条通知里有服务商不收的内容(内容检查、HTTP 400),它就会带着整批一起失败,后面的事全都等着它;用户说话却照样有人答,谁也看不出管家卡住了。
// 断线、限流、密钥不对、服务商自己出错不是它的错,照旧只是等(stewardRefusal 回空);同一批【被拒】过三次,就对半拆开试,找出是哪一条,
// 把它放到一边、给用户留一行,别的接着处理。放到一边要两样齐全:它自己被拒过三次以上;上一次被拒之后别的回合成过一次、它单独再试还是被拒 ——
// 不然模型名写错了、什么都 400 的时候,会把好好的事一条条扔掉。报错说不清是不是冲着它来的,还要再单独试一次。
const STEWARD_REFUSALS_BEFORE_SPLIT = 3;
// 过一会儿可能就好的;最后两个是管家自己的对话这一刻读写不了(launch_error:not_saved、may_have_executed:answer_not_saved)。
const STEWARD_PASSING_ERRORS = new Set(['network_down', 'network', 'timeout', 'rate_limited', 'idle_timeout', 'provider_no_credit', 'provider_misconfigured', 'desktop_stopped', 'person_took_over', 'cancelled', 'interrupted', 'launch_error', 'may_have_executed']);
// 13t 为到点的定时任务单独叫醒管家的那两种(选地方、自己看一眼):没成由 13t 自己再来,不进收件箱的队,也不算哪条通知「模型不收」。
const stewardAskedAgainElsewhere = evt => ['dispatch', 'look'].includes(evt?.payload?.notice);
const stewardRefusals = new WeakMap();                       // 事件 -> { count, worked }:被拒过几次;上一次被拒时已经成过几个回合
// 这次没成是不是模型不收:'' = 不是,等着就好;'sure' = 明说不收(HTTP 4xx、内容检查、拒答);'maybe' = 说不清(没见过的报错、工具原地打转)。
// 答到一半才断的错误不带 HTTP 号码(04i providerWireStreamErrorText),所以服务商自己出错还要认它写的那几个词。
function stewardRefusal(errorClass, detail) {
  if (!errorClass || STEWARD_PASSING_ERRORS.has(errorClass.split(':')[0]) || /\bHTTP (?:408|425|429|5\d\d)\b/.test(detail)) return '';
  if (/\bHTTP 4\d\d\b|^Anthropic refusal\b|content.?(?:filter|policy|management)|data.?inspection|moderation/i.test(detail)) return 'sure';
  return /^(?:Provider|Anthropic|Responses) [^:]*:(?: (?:408|425|429|5\d\d)\b|.*(?:server.?error|internal.?error|api_error|unavailable|overload|rate.?limit|time.?out|timed out|had an error|try again))/is.test(detail) ? '' : 'maybe';
}
function stewardNoteRefusal(events, sure) {
  const rt = stewardRunnerRuntime, list = events.filter(evt => !stewardAskedAgainElsewhere(evt));
  const known = list.map(evt => stewardRefusals.get(evt) || { count: 0, worked: 0 });
  list.forEach((evt, i) => stewardRefusals.set(evt, { count: known[i].count + 1, worked: rt.worked }));
  if (list.length === 1) {
    rt.suspects = [];
    if (known[0].count >= STEWARD_REFUSALS_BEFORE_SPLIT && rt.worked > known[0].worked && (sure || rt.alone.has(list[0]))) { rt.alone.delete(list[0]); return list[0]; }
    rt.alone.add(list[0]);
  } else if (known.some(row => row.count + 1 >= STEWARD_REFUSALS_BEFORE_SPLIT)) rt.suspects = list;
  return null;
}
// 下一批取哪几条。平时就是队头三十条;正在找是哪一条时:可疑的一批取一半 → 单独试过、之后又有别的成了的那一条再单独试 → 别的 → 只剩单独的,一条条来。
function stewardNextBatch() {
  const rt = stewardRunnerRuntime, waits = evt => rt.queue.includes(evt);
  rt.queue = rt.queue.filter(evt => !stewardAskedAgainElsewhere(evt) && !StewardHooks.agreementSuperseded(evt?.payload));   // 抢占时排回来的旧提醒不再重发
  rt.suspects = rt.suspects.filter(waits);
  for (const evt of rt.alone) if (!waits(evt)) rt.alone.delete(evt);
  const half = rt.suspects.slice(0, Math.ceil(rt.suspects.length / 2)), proven = [...rt.alone].filter(evt => rt.worked > (stewardRefusals.get(evt)?.worked ?? Infinity)).slice(0, 1);
  const others = rt.queue.filter(evt => !rt.alone.has(evt)).slice(0, STEWARD_INBOX_EVENTS_PER_TURN);
  const batch = [half, proven, others, rt.queue.slice(0, 1)].find(rows => rows.length) || [];
  rt.queue = rt.queue.filter(evt => !batch.includes(evt));
  return batch;
}
// 一次没成之后歇多久。正在找是哪一条、而且还不像「什么都不收」(单独试过没成的不到两条)时,几秒就接着找;否则照退避来(找到一半断线了也是)。
// 试着的那一会儿新来的通知可能已经排了一个五秒的定时器:这里换掉它,不然间隔形同虚设。
function stewardPauseAfterFailure(wait) {
  const rt = stewardRunnerRuntime, searching = rt.suspects.length > 0 || (rt.alone.size > 0 && rt.queue.some(evt => !rt.alone.has(evt)));
  if (searching && rt.failedBy === 'refused' && rt.alone.size < 2) wait = Math.min(wait, STEWARD_DEBOUNCE_MS);
  if (rt.debounceTimer) { clearTimeout(rt.debounceTimer); rt.debounceTimer = null; }
  if (wait) rt.retryAt = Date.now() + wait;
  stewardScheduleInboxDrain();
}
// 放到一边:在对话里留一行(只给人看;不进发给模型的历史 —— 那里面可能正是它不收的字),并记成处理过,重启不再翻出来。
// 回合的槽位还占着的时候做:没有别的回合同时在写这份对话。那一行写不进去(对话文件被占着)就不放:回 false,它照旧等着。
async function stewardSetAside(evt, config) {
  const en = String(config && config.locale || '').startsWith('en'), sid = safeSessionId(evt.sessionId), tries = stewardInboxRetryCounts.get(evt) || 0;
  const title = (sid ? await stewardDisplayTitleOf(sid) : '') || stewardSanitizeText(evt.payload && evt.payload.title || '');
  const about = en ? (title ? ` about "${title}"` : '') : title ? `关于「${title}」的` : '';
  const say = en ? `The model could not deal with one notice${about} (${tries} tries). I have put it aside and go on with the rest.${sid ? ' Please have a look at that thread.' : ''}`
    : `有一条${about}通知，模型一直处理不了（试了 ${tries} 次）。我先把它放在一边，接着处理别的。${sid ? '请你打开那条线程看一眼。' : ''}`;
  const reply = { say, why: '', acts: sid ? [{ label: en ? 'Open' : '打开', kind: 'open_thread', sessionId: sid, named: true }] : [], actions: [], parsed: true, trigger: { kind: 'set_aside' } };
  const written = await mutateSession(STEWARD_SESSION_ID, fresh => {
    if (!Array.isArray(fresh.messages)) fresh.messages = [];
    const told = !Number.isInteger(fresh.providerHistoryCursor) || fresh.providerHistoryCursor >= fresh.messages.length;
    fresh.messages.push({ role: 'assistant', content: say, createdAt: nowIso(), steward: reply });
    if (told) fresh.providerHistoryCursor = fresh.messages.length;
  }, { writer: 'steward_set_aside' }).catch(() => null);
  if (!written || !written.ok) { stewardRunnerRuntime.alone.add(evt); stewardRunnerRuntime.queue.push(evt); return false; }
  logEvent({ kind: 'steward_event_set_aside', inboxSeq: stewardSeqOf(evt), sessionId: sid, tries });
  await stewardNoteHandled([evt]);
  stewardWorksAgain('model');                                // 放下的只是这一条,别的照做
  stewardRunnerRuntime.lastReply = { ...reply, trigger: 'inbox', circuit: null, sessionId: STEWARD_SESSION_ID, at: nowIso() };
  RUYI_EVENTS.emit('steward.say', { turnSeq: 0, trigger: 'inbox' });
  return true;
}
// 3.2:上一次没成(模型连不上、预算到顶)时,整个队都在等,最多一分钟试一次。那不是「正在进行的工作」:算进去的话,
// 管家的模型一坏,备份和搬动就永远等不到空闲。每次重试都从队头取 30 条,所以只看「试过的那几条」不够。成一次就照常算。
function stewardQueuedWork() {
  return stewardRunnerRuntime.stopped || stewardRunnerRuntime.inboxStuck ? 0 : stewardRunnerRuntime.queue.length;
}
function stewardInboxRetryDelay(events) {
  const tries = Math.max(0, ...(Array.isArray(events) ? events : []).map(evt => stewardInboxRetryCounts.get(evt) || 0));
  return tries ? Math.min(STEWARD_RETRY_MAX_MS, 1000 * 2 ** Math.min(10, tries)) : 0;
}
// 116-3 P1-10:排空是【自持】的。修前只有「轮询器又写了新的一批」才会排一次定时器,于是一次大批量
// 积压超过 30 条之后,只要活动很快安静下来,剩下的条目会一直躺在内存队列里没人处理(而且是纯内存态,
// 进程重启整份丢失);用户来跟管家说话也不会把它清掉。现在:一批处理完队列还有就接着排一个定时器;
// 用户回合结束时也顺带踢一次(用户说话本来就会解除无进展退避,顺手把积压带走)。
// 116-4:队列里有没有「有人正等着的那一句答案」。
function stewardQueueHasQuickAnswer(rows) {
  return (Array.isArray(rows) ? rows : []).some(r => r && r.kind === 'done' && r.payload && r.payload.quick === true);
}
// 2026-10:队列里有没有「线程正卡在上面等」的权限/提问待决(13i 投影出来的那一路:payload 带 interventionId)。
function stewardQueueHasBlockingAsk(rows) {
  return (Array.isArray(rows) ? rows : []).some(r => r && r.payload && r.payload.interventionId
    && (r.payload.interventionType === 'permission' || r.payload.interventionType === 'question'));
}
function stewardInboxDebounceMs(rows) {
  if (stewardQueueHasQuickAnswer(rows)) return STEWARD_QUICK_DEBOUNCE_MS;
  if (stewardQueueHasBlockingAsk(rows)) return STEWARD_BLOCKING_DEBOUNCE_MS;
  return STEWARD_DEBOUNCE_MS;
}
// 2026-10(用户:「用户在看提问、权限,管家被立刻唤醒也不要插手」):起回合之前,把【用户此刻正看着】的那几条待决
// (在场信号 viewing,见 13r / 13i)从这一批里拿出来先扣着 —— 不为它起回合,也就不会去插手。收件箱那一行照常在
// (安静卡、到访摘要都读它),扣的只是「管家处理」这一步。每 STEWARD_VIEW_RECHECK_MS 重判一次:已经结算的作罢;
// 用户不看了(收起弹窗 / 走开一分钟)就排回队头、照常排空。工具层另有一道同判据的门(13k stewardUserViewingAsk)。
function stewardViewedPendingStillOpen(evt) {
  const payload = (evt && evt.payload && typeof evt.payload === 'object') ? evt.payload : {};
  if (payload.interventionType === 'permission') return pendingPermissions.has(String(payload.interventionId || ''));
  return stewardPendingStillOpen(evt);
}
function stewardRecheckViewHeld() {
  const held = Array.isArray(stewardRunnerRuntime.viewHeld) ? stewardRunnerRuntime.viewHeld : [];
  const viewing = stewardViewingSessionIds(stewardPresenceRows());
  const keep = [];
  const release = [];
  for (const evt of held) {
    if (!stewardViewedPendingStillOpen(evt)) continue;
    if (viewing.has(String(evt.sessionId || ''))) keep.push(evt); else release.push(evt);
  }
  stewardRunnerRuntime.viewHeld = keep;
  if (!keep.length && stewardRunnerRuntime.viewHeldTimer) {
    clearInterval(stewardRunnerRuntime.viewHeldTimer);
    stewardRunnerRuntime.viewHeldTimer = null;
  }
  if (release.length && !stewardRunnerRuntime.stopped) {
    stewardRunnerRuntime.queue.unshift(...release);
    stewardScheduleInboxDrain();
  }
}
function stewardHoldViewedEvents(batch) {
  const list = Array.isArray(batch) ? batch : [];
  const viewing = stewardViewingSessionIds(stewardPresenceRows());
  if (!viewing.size) return list;
  const run = [];
  for (const evt of list) {
    const key = viewing.has(String((evt && evt.sessionId) || '')) ? stewardPendingKeyOf(evt) : '';
    if (!key) { run.push(evt); continue; }
    if (!stewardRunnerRuntime.viewHeld.some(item => stewardPendingKeyOf(item) === key)) stewardRunnerRuntime.viewHeld.push(evt);
  }
  while (stewardRunnerRuntime.viewHeld.length > STEWARD_VIEW_HELD_MAX) stewardRunnerRuntime.viewHeld.shift();
  if (stewardRunnerRuntime.viewHeld.length && !stewardRunnerRuntime.viewHeldTimer) {
    const timer = setInterval(stewardRecheckViewHeld, STEWARD_VIEW_RECHECK_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    stewardRunnerRuntime.viewHeldTimer = timer;
  }
  return run;
}
function stewardScheduleInboxDrain(retryDelayMs = 0) {
  if (stewardRunnerRuntime.inflight?.kind === 'reset') return;
  if (stewardRunnerRuntime.stopped) return;
  if (!stewardRunnerRuntime.queue.length) return;
  // 116-4:去抖时长由【队列内容】决定,不由调用方决定 —— 五个调用点一行都不用改,新语义自动覆盖全部。
  const debounce = stewardInboxDebounceMs(stewardRunnerRuntime.queue);
  // 170-4:模型连不上的时候,新来的通知说明不了它好了 —— 修前每来一条就 5 秒后再试一次,间隔形同虚设。现在一起等到点;
  // 只有线程正停着等答复(或用户等着的速查答案)时最多等一分钟。用户的话答上了、设置改过,就不等了(stewardRetrySoon)。
  // 时钟往回拨过的话 retryAt 会落在几小时以后:最多还是十分钟。
  const rest = Math.min(STEWARD_RETRY_MAX_MS, Math.max(0, (stewardRunnerRuntime.retryAt || 0) - Date.now()));
  // 上一次是模型不收先前那几条(不是连不上):一次都没试过的不陪着等,自己先走。它成了,也正好证明模型是通的。
  const fresh = stewardRunnerRuntime.failedBy === 'refused' && stewardRunnerRuntime.queue.some(evt => !stewardInboxRetryCounts.has(evt));
  const pause = Math.max(Number(retryDelayMs) || 0, fresh ? 0 : rest), delay = Math.max(debounce, debounce < 5000 ? Math.min(pause, 60000) : pause);
  if (stewardRunnerRuntime.debounceTimer) {
    // 已经排着的那个更快或一样快:不动。更慢:重排 —— 否则一条先到的普通通知会把速查答案一起按住 5 秒。
    if (delay >= stewardRunnerRuntime.debounceMs) return;
    clearTimeout(stewardRunnerRuntime.debounceTimer);
    stewardRunnerRuntime.debounceTimer = null;
  }
  stewardRunnerRuntime.debounceMs = delay;
  if (rest) stewardRunnerRuntime.retryAt = Date.now() + delay;   // 页面上写的「几点再试」就是定时器真的会响的那一刻
  const timer = setTimeout(() => {
    stewardRunnerRuntime.debounceTimer = null;
    stewardRunnerRuntime.debounceMs = -1;
    if (!stewardRunnerRuntime.queue.length) return;
    // 停收新活期间不再重试那些暂时做不了的;恢复时 13ag 的 resume 会重新排空。
    if (!stewardQueuedWork() && typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.status && WorkDataMaintenanceHooks.status().phase !== 'open') return;
    const drain = () => {
    if (stewardRunnerRuntime.stopped) return;
    const batch = stewardHoldViewedEvents(stewardNextBatch());
    if (!batch.length) { stewardScheduleInboxDrain(); return; }
    stewardRunnerRuntime.taken = batch;
    void runStewardTurn({ trigger: 'inbox', events: batch }).finally(() => { if (stewardRunnerRuntime.taken === batch) stewardRunnerRuntime.taken = []; }).then(
      // 用户预算暂时触顶时每分钟重判，预算恢复后继续处理积压；明确停机仍不排回合。
      result => {
        if (result?.ok) { stewardRunnerRuntime.inboxStuck = false; stewardRunnerRuntime.retryAt = 0; }
        if (result?.ok || result?.circuit) stewardScheduleInboxDrain(result.ok ? 0 : 60000);
        else if (result?.setAside) { stewardRunnerRuntime.inboxStuck = false; stewardRunnerRuntime.retryAt = 0; stewardPauseAfterFailure(0); }
        else stewardPauseAfterFailure(stewardInboxRetryDelay(batch));
      },
      () => {
        stewardRequeueFailedInboxBatch(batch, 'unexpected_error');
        stewardPauseAfterFailure(stewardInboxRetryDelay(batch));
      },
    );
    };
    if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.continueOwner) void WorkDataMaintenanceHooks.continueOwner(stewardRunnerRuntime, drain).catch(() => {}); else drain();
  }, delay);
  if (timer && typeof timer.unref === 'function') timer.unref();
  stewardRunnerRuntime.debounceTimer = timer;
}
// 有理由相信模型又通了(用户的话刚答上、设置改过):等着的不必再等到点。
function stewardRetrySoon() {
  if (!stewardRunnerRuntime.retryAt) return;
  stewardRunnerRuntime.retryAt = 0;
  stewardRunnerRuntime.alone.clear();
  stewardScheduleInboxDrain();
}
// 给 /api/steward/state:正等着下一次尝试时回 { at, tries, why },正在试时 at 是空串,平时回 null。why = 'refused'(模型连得上、但处理不了这一批)
// 或那次失败的 errorClass(06 ERROR_CLASSES):密钥不对、没余额要人去处理,不能都说成连不上。
// 失败不再写进对话,页面上那一行(steward-retry-line.js)就是唯一看得见它的地方。还没选模型、对话文件被占着不是「模型连不上」:那两样页面另有话说。
function stewardRetryState() {
  const { retryAt, queue, taken, stopped, failedBy } = stewardRunnerRuntime, trying = taken.length > 0;
  const rows = trying ? taken : queue, tries = Math.max(0, ...rows.map(evt => stewardInboxRetryCounts.get(evt) || 0));
  if (stopped || failedBy === 'engine_unavailable' || !tries || !(trying || retryAt > Date.now())) return null;
  return { at: trying ? '' : new Date(retryAt).toISOString(), tries, why: failedBy };
}
function stewardOnInboxBatch(rows) {
  if (stewardRunnerRuntime.stopped) return;
  // 启动时按线程找回来的那几件(没有号码)可能比箱子里的那一行先到:同一条线程的同一个回合只说一次。只在箱子那一半还没补完时比 ——
  // 过后不比:撤回重说以后,同一个回合号会是另一件事。
  const told = [], list = (Array.isArray(rows) ? rows.filter(Boolean) : []).filter(row => {
    if (row.payload?.source === 'launch_refused') { stewardHoldRefusal(row); return false; }   // restart: wait for another reason to speak
    const twin = stewardRuntime.catchUpDue && stewardSeqOf(row) && stewardHandled.recovered.find(evt => stewardSameTurn(row, evt)), at = twin ? stewardRunnerRuntime.queue.indexOf(twin) : -1;
    if (at >= 0) stewardRunnerRuntime.queue.splice(at, 1);                   // 还排着:换成箱子里的这一行,它带着交付与号码
    else if (twin) told.push(row);                                           // 已经说过了
    return !twin || at >= 0;
  });
  if (told.length) void stewardNoteHandled(told);
  if (!list.length) return;
  // 新事实代表新的处置机会，历史上几次「无需动作」不能把后来的线程交付和待决一起封死。
  stewardRunnerRuntime.noProgress = 0;
  if (!stewardRunnerRuntime.queue.length) stewardRunnerRuntime.inboxStuck = false;   // 没有在等的了:新来的照常算工作
  stewardRunnerRuntime.queue.push(...list);
  for (const row of list) stewardRuntime.unheard.delete(stewardSeqOf(row));
  stewardScheduleInboxDrain();
}

// ────────────────────────────────────────────────────────────────────────────
// 重启之后接着处理(170-3)。启动时的第一拍跑完就来一次,两样东西合起来排队:
//   ① 箱子里收到了、管家没处理的那些行(13m stewardUnhandledRows);
//   ② 13p stewardRecoveryEvents:没做完、由管家看着的线程(它一直就有,只看线程此刻的样子,不看箱子)。
// 同一条线程的同一个回合只算一件:箱子里那一行留下(它带着交付与号码),恢复那一条让开;第一拍刚收进来、已经在队里的也算数。
// 反过来不成立 —— 箱子里那一行处理过、线程却还没做完时,恢复照旧来:管家当时递出去的那句话可能跟着程序一起没了。
// ────────────────────────────────────────────────────────────────────────────
async function stewardStillOpen(row, heads) {
  if (row.kind === 'needs_you') return stewardInboxPendingState(row, stewardRuntime.cursor.pendingIds) !== 'not_pending';   // 答过的、随重启作废的不再问
  if (row.kind === 'reminder') return true;                                  // 定时任务自己标了要管家看的(13m stewardUnhandledRows 只放这一种过来)
  if (!heads.has(row.sessionId)) heads.set(row.sessionId, await stewardReadSessionHead(row.sessionId));   // 忙了一夜的线程有上百行,头只读一次
  const head = heads.get(row.sessionId);
  if (!head || !head.id || stewardWatchOf(head) === false) return false;     // 线程没了,或用户说了「别盯了」
  const turnSeq = Number(row.payload && row.payload.turnSeq) || 0, last = head.stewardLastTurn;
  if (turnSeq > 0 && Number(head.turnSeq) > turnSeq) return false;           // 之后又开过回合:由那个回合自己来说
  return !(['failed', 'stalled', 'budget'].includes(row.kind) && last && last.ok === true && Date.parse(last.at) > Date.parse(row.at));   // 班组那几类不带回合号:之后有一回合好好做完了,就不再提旧的失败
}
function stewardSameTurn(row, recovered) {
  const payload = row.payload || {};
  return row.sessionId === recovered.sessionId && Number(payload.turnSeq) === recovered.seq
    && (row.kind === 'failed' || (row.kind === 'done' && payload.source === 'session_turn'));
}
// 上一次启动里已经答完、动作也做完(答复盖过管家的章),只差没来得及记下「处理过」的那几条:对话里那条通知写着它们的号码。
// 通知比那一行还旧的不算 —— 箱子被换回旧的一份以后,同一个号码会再用一次。
async function stewardToldBefore(rows) {
  const told = new Set();
  if (!rows.length) return told;
  const session = await loadSession(STEWARD_SESSION_ID).catch(() => null), at = new Map(rows.map(row => [row.inboxSeq, Date.parse(row.at)]));
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  for (let i = messages.length - 1, stamped = false; i >= 0; i--) {
    const message = messages[i] || {};
    if (message.role === 'assistant' && message.steward && message.steward.trigger?.kind !== 'set_aside') stamped = true;
    if (message.role !== 'user') continue;
    if (stamped && message.meta?.origin === 'inbox') for (const seq of message.meta.inboxSeqs || []) if (Date.parse(message.createdAt) >= at.get(seq)) told.add(seq);
    stamped = false;
  }
  return told;
}
// 回 true = 箱子里的那一半补完了。读不成(箱子或记录正被别的程序占着、第一拍没跑成)就回 false,13i 在下一次看成了以后再叫一次,
// 那一次只补箱子(rowsOnly):线程那一半启动时已经看过。
async function stewardCatchUpAfterStart(config, { rowsOnly = false } = {}) {
  let found = null;
  if (stewardRuntime.loadedSeq >= 0) {
    await stewardOpenSeen().catch(() => {});                 // 170-9:从启动起就记着「还活着」,也认出关着的那一段。箱子还没装载时不来:它会替第一拍装载,同一回合就要说两遍
    try { await stewardOpenHandled(); found = await stewardUnhandledRows(); }
    catch (error) { logEvent({ kind: 'steward_catch_up_failed', error: String((error && error.code) || error).slice(0, 100) }); }
  }
  const { rows, old } = found || { rows: [], old: [] }, heads = new Map(), told = await stewardToldBefore(rows), open = [], over = [];
  for (const row of rows) (!told.has(row.inboxSeq) && await stewardStillOpen(row, heads) ? open : over).push(row);
  // 装不下的时候先留要紧的;同样要紧的留新的。放弃了几条写进日志:太旧的一个数,装不下的一个数。
  const missed = open.length <= STEWARD_REPLAY_MAX ? open : [...open].sort((a, b) => stewardReplayRank(a) - stewardReplayRank(b) || b.inboxSeq - a.inboxSeq).slice(0, STEWARD_REPLAY_MAX).sort((a, b) => a.inboxSeq - b.inboxSeq);
  const cut = open.filter(row => !missed.includes(row)), unfinished = rowsOnly ? [] : await stewardRecoveryEvents(config).catch(() => []);
  // 从这里到排进队里没有 await:上面读盘的那一会儿,第一拍收进来的可能已经在处理、甚至处理完了。
  const rt = stewardRunnerRuntime;
  if (rt.stopped) return false;   // 这一会儿里程序要关了(或按了停),队不再收:一条都不记 —— 只把过期的记成处理过,记录就会越过还等着的。下次启动重新看
  const waiting = new Set(stewardWaitingSeqs()), again = missed.filter(row => !waiting.has(row.inboxSeq) && !stewardHandled.done.has(row.inboxSeq) && row.inboxSeq > stewardHandled.upTo);
  const known = [...rt.queue, ...((rt.inflight && rt.inflight.events) || []), ...again];
  const rest = unfinished.filter(evt => !known.some(row => stewardSameTurn(row, evt)));
  stewardOnInboxBatch(again.concat(rest));
  if (!rowsOnly) stewardHandled.recovered = rest;
  // 先发生的先说;恢复那几条没有号码,排在最后。
  rt.queue.sort((a, b) => (stewardSeqOf(a) || Infinity) - (stewardSeqOf(b) || Infinity) || 0);
  if (found) stewardHandled.caughtUp = true;
  if (rows.length || old.length) logEvent({ kind: 'steward_catch_up', again: again.length, over: over.length, tooOld: old.length, tooMany: cut.length, unfinished: rest.length });
  await stewardNoteHandled([...over, ...old, ...cut]);
  return Boolean(found);
}

// ────────────────────────────────────────────────────────────────────────────
// 到访(§8.9「每次打开」;170-7:一次到访 = 你来了,而上次你说话或看着这一页已经是 stewardVisitIdleMinutes 以前)。
//
// 「你不在的时候」是【确定性】的:由 13h1 从记录里拼,不调模型 —— 打开如意的第一屏不该
// 等一次模型往返,也不该因为端点不通就什么都看不到。
// ────────────────────────────────────────────────────────────────────────────
function stewardVisitsDir() { return path.join(stewardDir(), STEWARD_VISITS_DIR); }
const stewardArchiveChains = new Map(); // one read/persist/truncate transaction per conversation

// 归档文件名:ISO 时间戳里的 ':' 与 '.' 在 Windows 文件名里非法,换成 '-'(§CONTRIBUTING 第 4 条)。
function stewardVisitFileName(at) {
  return String(at || nowIso()).replace(/[:.]/g, '-') + '.json';
}

const stewardVisitStore = file => WorkDataStore.createText({ file: () => file, passReadError: true, writeJson: atomicWriteJson });

async function stewardUnusedVisitFile(baseFile) {
  for (let collision = 0; ; collision++) {
    const file = collision ? baseFile.replace(/\.json$/, '-' + makeId('archive') + '-' + collision + '.json') : baseFile;
    try { await stewardVisitStore(file).read(); }
    catch (error) {
      if (error && error.code === 'ENOENT') return file;
      throw error; // unreadable ciphertext or an occupied/unreadable path is never permission to overwrite
    }
    // An existing archive remains untouched. The process-wide archive
    // chain prevents a second local archiver from claiming the same missing path before it persists.
  }
}

async function stewardTrimVisits() {
  const dir = stewardVisitsDir();
  const files = (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json')).sort();
  if (files.length <= STEWARD_VISITS_KEEP) return;
  for (const file of files.slice(0, files.length - STEWARD_VISITS_KEEP)) {
    await fsp.unlink(path.join(dir, file)).catch(() => {});
  }
}

// ── 以前的对话(只读;页面上「新对话」旁边那一枚)──────────────────────────────────────────
// 管家的旧对话都在 stewardVisitsDir():「新对话」、按次归档、按 24 小时归档。压缩上下文不往这里写,它只动 providerHistory,话还在当前对话里。
// 只经 stewardVisitStore 读(加密时由它解);发给页面的只有说过的话和时间,工具参数、备注、附件都不出去。
const STEWARD_TALK_ID = /^\d{4}-\d\d-\d\dT[0-9A-Za-z_-]{8,100}$/;   // 归档文件名去掉 .json;没有点和斜杠,拼不出别的目录
const STEWARD_TALK_LIMITS = Object.freeze({
  page: 30,                      // 一页几段
  listBytes: 4 * 1024 * 1024,    // 再大的那一段,列表里只给日期:不为一行字读几十 MB
  messages: 300, chars: 1000000, // 打开一段最多发多少,从最后往前数
  text: 20000,                   // 一句话最多发多少
});

async function stewardTalkRead(id) {
  const raw = JSON.parse(await stewardVisitStore(path.join(stewardVisitsDir(), id + '.json')).read());
  if (!raw || raw.sessionId !== STEWARD_SESSION_ID || !Array.isArray(raw.messages)) throw new Error('not a steward archive');
  return stewardTalkRows(raw.messages);
}
function stewardTalkRows(messages) {
  // 收件箱触发的那条 user 消息是系统事件,不是用户说的话(与页面画历史同一判据)。
  // 管家没说话的那几次(170-8 的巡检、只给了按钮的)没有可读的字,不列;刚写完就被用户的话抢先、还没盖章的空回答也一样。
  const spoken = m => typeof m.steward?.say === 'string' ? m.steward.say : stewardUnsaid(String(m.content || ''), String(m.content || ''), false).empty ? '' : m.content;
  return messages.filter(m => m && (m.role === 'assistant' || (m.role === 'user' && !(m.meta && m.meta.origin === 'inbox'))))
    .map(m => ({ role: m.role, at: String(m.createdAt || ''), text: String((m.role === 'assistant' ? spoken(m) : m.content) || '') }))
    .filter(row => row.role === 'user' || row.text.trim());
}
async function stewardTalkShown(row) {   // 与页面读当前对话同一套本机显示还原:只有管家的话里会有替换过的值
  return row.role === 'assistant' ? PrivacyGateway.displayText(STEWARD_SESSION_ID, row.text, { json: true }) : row.text;
}
async function stewardTalkRow(id) {
  const at = id.replace(/^(.{13})-(\d\d)-(\d\d)-(\d{3}Z).*$/, '$1:$2:$3.$4');   // 文件名里的时间:内容读不出来时只剩它
  try {
    if ((await fsp.stat(path.join(stewardVisitsDir(), id + '.json'))).size > STEWARD_TALK_LIMITS.listBytes) return { id, from: at, to: at, words: '', large: true };
    const said = await stewardTalkRead(id);
    if (!said.length) return null;   // 空着的时候按了「新对话」
    const first = said.find(row => row.role === 'user' && row.text.trim()) || said[0];
    return { id, from: said[0].at || at, to: said.at(-1).at || at, words: (await stewardTalkShown(first)).trim().slice(0, 120) };
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;   // 归档没成、刚被收回
    return { id, from: at, to: at, words: '', unreadable: true };
  }
}
async function stewardTalksList(before) {
  const names = await fsp.readdir(stewardVisitsDir()).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const ids = names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(id => STEWARD_TALK_ID.test(id) && (!before || id < before)).sort().reverse();
  const talks = [];
  let next = '';
  for (const id of ids) {
    if (talks.length === STEWARD_TALK_LIMITS.page) { next = talks.at(-1).id; break; }
    const row = await stewardTalkRow(id);
    if (row) talks.push(row);
  }
  return { ok: true, talks, next, keep: STEWARD_VISITS_KEEP };
}
// 当前这段对话里更早的话(「看更早的」):这一次到访之前说的,每次一段,从新往旧。只给说过的话,与下面打开一段旧对话同一个样子。
const STEWARD_EARLIER_PAGE = 30;
async function stewardEarlierTalk(before, page = STEWARD_EARLIER_PAGE) {
  const session = await loadSession(STEWARD_SESSION_ID, 0, 0, SESSION_LOAD_OMIT_PROVIDER);
  const said = stewardTalkRows((session && session.messages) || []).filter(row => row.at && row.at < before);
  let start = Math.max(0, said.length - page);
  while (start > 0 && said[start - 1].at === said[start].at) start -= 1;   // 下一段按时间接着往前:同一刻的几句不拆开
  return { ok: true, messages: await stewardTalkLines(said.slice(start)), more: start > 0 };
}
async function stewardTalkOpen(id) {
  let said;
  try {
    if (!STEWARD_TALK_ID.test(id)) throw Object.assign(new Error('bad id'), { code: 'ENOENT' });
    said = await stewardTalkRead(id);
  } catch (error) {
    if (error && error.code === 'ENOENT') return stewardFail('steward.talk_not_found', 'this earlier conversation is not there any more');
    if (String((error && error.code) || '').startsWith('work_data')) throw error;   // 密文:那句话说得出怎么办
    return stewardFail('steward.talk_unreadable', 'this earlier conversation cannot be read');
  }
  let start = said.length, chars = 0;
  while (start > 0 && said.length - start < STEWARD_TALK_LIMITS.messages && chars < STEWARD_TALK_LIMITS.chars) chars += Math.min(said[--start].text.length, STEWARD_TALK_LIMITS.text);
  return { ok: true, id, messages: await stewardTalkLines(said.slice(start)), omitted: start };
}
async function stewardTalkLines(said) {
  const messages = [];
  for (const row of said) {
    const text = await stewardTalkShown(row);
    messages.push({ role: row.role, at: row.at, text: text.slice(0, STEWARD_TALK_LIMITS.text), ...(text.length > STEWARD_TALK_LIMITS.text ? { cut: true } : {}) });
  }
  return messages;
}

// A reset occupies the existing runner slot. Older waiters observe the generation
// change and cancel; inbox events remain queued for the next conversation.
async function stewardResetConversation() {
  const current = stewardRunnerRuntime.inflight;
  if (current?.kind === 'reset') return current.promise;
  stewardRunnerRuntime.conversationGeneration += 1;
  const entry = { kind: 'reset', promise: null };
  stewardRunnerRuntime.inflight = entry;
  if (stewardRunnerRuntime.debounceTimer) {
    clearTimeout(stewardRunnerRuntime.debounceTimer);
    stewardRunnerRuntime.debounceTimer = null;
    stewardRunnerRuntime.debounceMs = -1;
  }
  if (current) {
    current.cancelled = 'reset';
    if (current.kind === 'inbox' && !current.settled) stewardRunnerRuntime.queue.push(...(current.events || []));
    stewardAbortInflight(current);
  }
  entry.promise = (async () => {
    try {
      stopSession(STEWARD_SESSION_ID, 'reset');
      if (current?.promise) {
        let timer;
        const settled = await Promise.race([
          current.promise.then(() => true),
          new Promise(resolve => { timer = setTimeout(() => resolve(false), 8000); }),
        ]).finally(() => clearTimeout(timer));
        if (!settled) {
          // Keep the old turn in its slot until its own finally releases it.
          stewardRunnerRuntime.inflight = current;
          throw new Error('上一回合仍未停止，请稍后再开始新对话');
        }
      }
      if (!await waitMissionTurnSettled(STEWARD_SESSION_ID)) throw new Error('上一回合仍未停止，请稍后再开始新对话');
      const config = await readConfig();
      const archive = await stewardArchiveConversation(config, stewardRunnerRuntime.visit.startedAt || nowIso(), { reset: true });
      await writeSessionNotes(STEWARD_SESSION_ID, '');
      stewardRunnerRuntime.lastReply = null;
      stewardRunnerRuntime.noProgress = 0;
      stewardRunnerRuntime.circuit = null;
      _stewardReadBudget.delete(STEWARD_SESSION_ID);
      await stewardOpenSeen().catch(() => {});
      stewardPersonHere(config, { force: true });
      Object.assign(stewardSeen, { away: null, archiveDue: false });   // 你就在这里:没有「不在的时候」要说
      void stewardSaveSeen();
      logEvent({ kind: 'steward_conversation_reset', archived: archive.archived });
      return { ok: true, archive, startedAt: stewardRunnerRuntime.visit.startedAt };
    } catch (error) {
      if (isStorageFailure(error)) return stewardFail(error.code, error.message, { params: error.apiParams });
      return stewardFail('steward.reset_failed', String(error?.message || error));
    } finally {
      if (stewardRunnerRuntime.inflight === entry) stewardRunnerRuntime.inflight = null;
      stewardScheduleInboxDrain();
    }
  })();
  return entry.promise;
}

// 按 stewardConversationRetention 归档管家会话历史。
//   visit   : 整段归档后清空(默认,§8.1 原则 8「对话不是档案」);
//   24h     : 只归档 24 小时前的消息,近 24 小时留在会话里;
//   forever : 不归档不清空。
// 返回 { archived, file, kept }。
async function stewardArchiveConversation(config, startedAt, options = {}) {
  return runKeyedChain(stewardArchiveChains, STEWARD_SESSION_ID, async () => {
    const retention = options.reset === true ? 'visit' : String((config && config.stewardConversationRetention) || 'forever');
    if (retention === 'forever') return { archived: 0, file: '', kept: -1 };
    const session = await loadSession(STEWARD_SESSION_ID).catch(error => {
      if (String(error && error.code || '').startsWith('work_data')) throw error;
      return null;
    });
    // null 有两种:没有这条会话,或这一刻读不了(别的程序正开着它)。后一种什么都不许动 —— 修前「新对话」没有归档就把备注清空,还回 ok:true。
    if (!session && await fsp.stat(sessionPath(STEWARD_SESSION_ID)).then(() => true, error => error.code !== 'ENOENT'))
      throw storageFailure('storage.read_failed', sessionPath(STEWARD_SESSION_ID));
    const notes = options.reset ? await readSessionNotes(STEWARD_SESSION_ID, { strict: true }) : null;
    if (!session && !notes) return { archived: 0, file: '', kept: 0 };   // 会话没了而备注还在:那是那段对话仅剩的文字,照样先归档
    if (options.generation !== undefined && options.generation !== stewardRunnerRuntime.conversationGeneration) throw new Error('conversation changed');
    const baseGen = Number(session?.rewindGen) || 0;   // 128b:归档文件与截断必须基于同一份正文
    const messages = Array.isArray(session?.messages) ? session.messages : [];
    if (!messages.length && !options.reset) return { archived: 0, file: '', kept: 0 };
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const keepFrom = retention === '24h'
      ? messages.findIndex(m => {
        const at = Date.parse(String((m && m.createdAt) || ''));
        return Number.isFinite(at) && at >= cutoff;
      })
      : messages.length;
    // 170-7:这一次到访里说过的话不归档 —— 你可能先开口、页面后来报到。
    const thisVisit = options.before ? messages.findIndex(m => Date.parse(String((m && m.createdAt) || '')) >= Date.parse(options.before)) : -1;
    const splitAt = Math.min(keepFrom < 0 ? messages.length : keepFrom, thisVisit < 0 ? messages.length : thisVisit);
    const archived = messages.slice(0, splitAt);
    if (!archived.length && !options.reset) return { archived: 0, file: '', kept: messages.length };
    const at = nowIso();
    const baseFile = path.join(stewardVisitsDir(), options.reset ? stewardVisitFileName(at).replace('.json', '-' + makeId('reset') + '.json') : stewardVisitFileName(startedAt || at));
    await fsp.mkdir(stewardVisitsDir(), { recursive: true });
    const file = await stewardUnusedVisitFile(baseFile);
    const archive = {
      schema: STEWARD_VISIT_SCHEMA,
      sessionId: STEWARD_SESSION_ID,
      startedAt: String(startedAt || ''),
      archivedAt: at,
      retention,
      messages: archived,
      ...(options.reset ? { sessionNotes: notes } : {}),
    };
    // Preserve the old JSON bytes while OFF. While ON, sealing must finish before live truncation.
    await stewardVisitStore(file).write(JSON.stringify(archive, null, 2));
    if (!session) return { archived: 0, file: path.basename(file), kept: 0 };
    // 正文按保留策略截断。providerHistory 与消息不是一一对应(工具轮次更多),整段清空是唯一
    // 安全的做法:留半截会让下一回合带着孤儿 tool_calls 去请求(strict provider 直接 400)。
    // 128b:修前是裸 saveSession(...).catch —— 被撤回闸丢掉时,归档文件已经写了、会话里那几条却还在(同一段对话存两份,
    // 下次拜访再归档一次)。现在截断带 expectGen 走 mutateSession:期间撤回过,或正文头部已不是刚归档的那几条,就不截断,
    // 并把刚写的归档文件删掉 —— 归档先写、截断后做的次序不变(截断之前归档一定已经在盘上,不会两头都没有)。
    let kept = messages.length - splitAt;
    let truncated = false;
    let storageError = null;
    try {
      const written = await mutateSession(STEWARD_SESSION_ID, fresh => {
        if (options.generation !== undefined && options.generation !== stewardRunnerRuntime.conversationGeneration) return { abort: 'conversation_changed' };
        const now = Array.isArray(fresh.messages) ? fresh.messages : [];
        const samePrefix = now.length >= splitAt && archived.every((m, i) => now[i] && now[i].createdAt === m.createdAt && now[i].role === m.role);
        if (!samePrefix) return { abort: 'prefix_changed' };
        fresh.messages = now.slice(splitAt);
        fresh.providerHistory = [];
        fresh.providerHistoryCursor = fresh.messages.length;
        fresh.autoCompactWatermark = 0;
        if (options.reset) {
          fresh.summary = '';
          fresh.claudeSessionId = null;
          fresh.attachments = [];
          delete fresh.stewardTaint;
        }
        kept = fresh.messages.length;
        return undefined;
      }, { writer: 'steward_archive', expectGen: baseGen, saveOpts: { shrinkBody: true, ...(options.reset ? { rewindBump: true, throwIfStale: true } : {}) } });   // 有意截短:不让 saveSession 当旧副本补回
      truncated = Boolean(written && written.ok);
    } catch (error) {
      truncated = false;
      if (String(error && error.code || '').startsWith('work_data')) storageError = error;
    }
    if (!truncated) {
      await fsp.unlink(file).catch(() => {});
      logEvent({ kind: 'steward_archive_rolled_back', sessionId: STEWARD_SESSION_ID, archived: archived.length });
      if (storageError) throw storageError;
      if (options.reset) throw new Error('conversation reset could not persist');
      return { archived: 0, file: '', kept: messages.length };
    }
    await stewardTrimVisits();
    return { archived: archived.length, file: path.basename(file), kept };
  });
}

// 待决列表(来自投影,不读磁盘 —— 投影本身就是可重建物化索引)。
async function stewardPendingList() {
  const index = await getPretenderProjectionIndex().catch(() => null);
  const out = [];
  for (const slice of (index && Array.isArray(index.sessions) ? index.sessions : [])) {
    const sid = slice && safeSessionId(slice.sessionId);
    if (!sid || sid === STEWARD_SESSION_ID) continue;
    for (const iv of (Array.isArray(slice.interventions) ? slice.interventions : [])) {
      if (!iv || iv.status !== 'pending') continue;
      if (out.length >= STEWARD_PENDING_LIST_MAX) return out;
      const live = (iv.type === 'question' ? pendingQuestions : iv.type === 'permission' ? pendingPermissions : null)?.get(String(iv.id));
      out.push({
        sessionId: sid,
        missionId: String(slice.missionId || sid),
        interventionId: String(iv.id || ''),
        requestedAt: iv.requestedAt, deadlineAt: live?.sessionId === sid ? live.deadlineAt || 0 : 0,
        type: String(iv.type || ''),
        title: await stewardDisplayTitleOf(sid),
        summary: stewardPendingOneLine(iv),
      });
    }
  }
  return out;
}

// 你在这里。新的一次到访由此开始时,读预算桶(§11.2 每回合 6 次 / 每到访 stewardReadBudgetChars)与无进展计数一起归零。
function stewardNotePerson(config, options) {
  if (!stewardPersonHere(config, options)) return false;
  try { _stewardReadBudget.delete(STEWARD_SESSION_ID); } catch { /* 桶是纯内存加速,清不掉也不影响正确性 */ }
  stewardRunnerRuntime.noProgress = 0;
  stewardRunnerRuntime.circuit = null;
  return true;
}
async function stewardPersonActs(config) { await stewardSeenReady(); stewardNotePerson(config); }   // 你说了一句,或按了管家给的按钮

// 归档这一次到访之前的话(只有把「保留多久」设成按次或 24 小时的人才有)。116-3 P0-6:归档与在途回合会并发读-改-写同一份会话,所以回合在跑时
// 不归档。170-7:也不再让页面等它(修前最多等 15 秒,等不到就什么都不画)—— 记着,下一次报到时再归。
async function stewardArchiveBeforeVisit(config, generation, previousStartedAt) {
  const seen = stewardSeen, none = { archived: 0, file: '', kept: -1 };
  seen.archiveDue = String(config.stewardConversationRetention || 'forever') !== 'forever';
  if (!seen.archiveDue || stewardRunnerRuntime.inflight) return none;
  const archive = await stewardArchiveConversation(config, previousStartedAt || nowIso(), { generation, before: seen.startedAt })
    .catch(error => ({ ...none, error: String((error && error.message) || error).slice(0, 300) }));
  seen.archiveDue = Boolean(archive.error);
  if (archive.error) { try { logEvent({ kind: 'steward_visit_archive_failed', error: archive.error }); } catch { /* 观测绝不反噬 */ } }
  return archive;
}

// 170-7:opts.seen = 页面开着、有人在动(每分钟最多报一次),opts.startedAt = 这个窗口上画着的是哪一次到访;opts.here === false = 页面自己打开的、窗口没有
// 焦点:照样给看,但不算你来过。每个窗口自己比:画着的不是现在这一次,就给它整份 —— 你先开口、先按了按钮,或者另一个窗口先问过,都不会让谁漏掉。
// 「你不在的时候」(170-9)从开始新的一次到访起,到下一次离开为止一直给:刷新一下页面不会把它弄丢。
async function stewardVisit(opts) {
  const generation = stewardRunnerRuntime.conversationGeneration;
  const options = (opts && typeof opts === 'object') ? opts : {};
  const config = await readConfig().catch(() => ({}));
  if (config.stewardEnabledV1 !== true) return stewardFail('steward.disabled', 'the workbench steward is disabled (stewardEnabledV1=false)');
  if (generation !== stewardRunnerRuntime.conversationGeneration || stewardRunnerRuntime.inflight?.kind === 'reset') return stewardFail('steward.busy', '正在开始新对话');
  await stewardSeenReady();
  const seen = stewardSeen, before = { startedAt: seen.startedAt, lastActivityAt: seen.lastActivityAt, inboxSeq: seen.inboxSeq, away: seen.away, archiveDue: seen.archiveDue };
  const force = options.force === true, nobody = options.here === false && !force, begins = !nobody && stewardNotePerson(config, { force });
  if (options.seen === true && options.startedAt === seen.startedAt) {   // 你一直在:只记下时刻
    if (seen.archiveDue) await stewardArchiveBeforeVisit(config, generation, '');
    return { ok: true, newVisit: false };
  }
  const shown = nobody && stewardVisitWouldBegin(config) ? stewardNextVisit(false) : { startedAt: seen.startedAt, away: seen.away };
  // newVisit:就是这一次来问才开始的,所以这一次到访里还一句话都没有;你先开口的那种不算,页面照常去拿说过的话。
  let newVisit = nobody ? shown.startedAt !== seen.startedAt : begins, archive = { archived: 0, file: '', kept: -1 };
  if (!nobody && seen.archiveDue) {
    archive = await stewardArchiveBeforeVisit(config, generation, before.startedAt);
    if (generation !== stewardRunnerRuntime.conversationGeneration) return stewardFail('steward.cancelled', 'conversation changed');
    if (archive.error) {
      // 116-3 P2-14:归档写不下去(磁盘满、目录被占用)不许悄悄当成归过了 —— 到访退回原样,下一次马上再试;原因带回去。
      Object.assign(seen, before);
      void stewardSaveSeen();
      Object.assign(shown, { startedAt: seen.startedAt, away: seen.away });
      newVisit = false;
    }
  }
  const away = shown.away ? await StewardHooks.awayReport(shown.away, config) : null, pending = await stewardPendingList();   // 没给成就抛:页面还画着旧的,下一次照样拿得到
  // 124 还债④(40 号文 §8.5 ④):**服务端不再自己挑「现在这一件」**,只把行投影出去。
  //
  // 修前这里有自己的一条挑选式:
  //     rows.find(needs_you) || rows.find(running) || rows[0]
  // 而界面那一份(public/js/thread-facts.js 的 focusThreadFor,124 走查② 之后是「等你 > 在跑 >
  // 最近发生的那一件」)判的是同一个问题:右栏「现在这一件」挑一条,问候语那枚「打开这一件」挑
  // 另一条。两处的第三档修前本来就不一样 —— 上面 stewardThreadDigestRows 的排序把 dispatching
  // 顶在「其余」之前,于是一条排队中的线程会赢过刚刚做完的那条。同一个问题两处判,迟早各说各话。
  //
  // 收法:这里只投影事实(id / 名字 / 五态 / 最后动静),挑哪一条由前端那一份纯函数判 —— 它有
  // unit 真值表与 focus-rail B1 两道锁,而本文件里再没有第二条挑选式(steward-runner.static 钉着)。
  // 帽子复用总览那一个(STEWARD_DIGEST_LIMITS.maxThreads = 40),不另起旋钮;行序保持
  // stewardThreadDigestRows 的优先序,所以裁掉的只可能是【既不等你也不在跑】的那些。
  const rows = await stewardThreadDigestRows(config).catch(() => []);
  const threads = rows.slice(0, STEWARD_DIGEST_LIMITS.maxThreads).map(row => ({
    sessionId: row.sessionId,
    // 116-5b:名字走显示名(缺摘要时回落到原话),与修前 focus.title 逐字同源。
    title: row.displayTitle || row.digest.title,
    state: row.state,
    updatedAt: row.updatedAt,
  }));
  return {
    ok: true,
    // 116-3 P2-14:归档失败时如实说「这次到访没真正开始」—— 时间戳没推进,下一次调用会立刻再试一次。
    newVisit,
    visit: { startedAt: shown.startedAt, lastActivityAt: seen.lastActivityAt },
    archive,
    away,                                                                                    // 170-9:上次你在之后发生的事;从没来过就是 null
    spent: away ? away.spent : await StewardHooks.spent().catch(() => null),
    earlier: (await stewardEarlierTalk(shown.startedAt, 1).catch(() => ({ messages: [] }))).messages.length > 0,   // 这段对话里还有更早的话,页面给一枚「看更早的」
    pending,
    // 124 还债④:不再回 focus —— 挑哪一条由前端那一份 focusThreadFor 判(§8.5 ④)。
    // 行里的名字仍走显示名(116-5b),与修前 focus.title 逐字同源。
    threads,
  };
}

// 117l D7(§11.9;用户走查第 7 条「一个针对复杂任务的强模型、一个简单任务的快速模型」):
// 把 06i 判出来的那一档落到刚建好的会话头上。判定在 06i(纯函数),这里只做两件够得着的事 ——
// 用 02 的归一器把它构造成 engineRoute,以及在「配了但端点已经被删」时记一条审计。
//   · 那一档没配 → 不写 session.engineRoute = createSession 的既有缺省(跟随全局),存量零变化;
//   · 端点已删 → 同样回落全局,但必须留下审计:否则用户会看到「我明明配了强模型」而无从解释
//     (不报错、不拒绝开线程是故意的 —— 模型配错不该把事儿卡死)。
// picked:用户点名的服务商(与模型),优先于这一档的配置。
function stewardApplyThreadTier(session, tier, config, picked) {
  const decided = stewardThreadEngineRoute(tier, config);
  let route = picked || decided.found
    ? normalizeSessionEngineRoute({ engine: 'openai', providerId: (picked || decided).providerId, model: (picked || decided).model })
    : null;
  if (route) { session.engineRoute = route; if (!picked && EffortLevels.ofRole(config, decided.tier)) session.threadEffort = EffortLevels.ofRole(config, decided.tier); }
  else {
    if (decided.fallback) logEvent({ kind: 'steward_thread_model_fallback', tier: decided.tier, providerId: decided.providerId, sessionId: session.id });
    // 133d:那一档没配 → 不留给全局缺省(可能是 Agent CLI),按 06i 的顺序挑一个 OpenAI 兼容端点。
    route = stewardEnsureOpenAiRoute(session, config, decided.tier);
  }
  return {
    tier: decided.tier,
    engine: route ? { providerId: route.providerId, model: route.model } : { providerId: '', model: '' },
  };
}
// 133d(用户 2026-09-21 拍板:管家开的线程只走 OpenAI 兼容端点,两个 CLI 只留给工作台里人用):会话头上已经是
// 可用的 OpenAI 对话路由就一字不动;否则按 06i stewardOpenAiFallback 的顺序挑一个写上并记审计;一个端点都没有 → 留全局缺省、记审计。
// 三个开线程的口(13k 线程/快问经 applyThreadTier、13t 定时任务直接调)都经这里,不许各自再判一遍。
function stewardEnsureOpenAiRoute(session, config, tier) {
  const inherited = normalizeSessionEngineRoute(session && session.engineRoute);
  const valid = inherited?.engine !== 'openai' || stewardChatModelAllowed(config?.providers?.find(p => p?.id === inherited.providerId), inherited.model);
  const current = valid ? inherited : null;
  if (current && current.engine === 'openai') return current;
  // While no model is chosen (02e), the first service of the list is nobody's choice: no route, and the gate of the turn asks (plan 167).
  const found = stewardOpenAiFallback(config);
  const fb = found && found.source === 'first' && sessionModelState(config, null) === 'none' ? null : found;
  const route = fb ? normalizeSessionEngineRoute({ engine: 'openai', providerId: fb.providerId, model: fb.model }) : null;
  if (route) {
    session.engineRoute = route;
    logEvent({ kind: 'steward_thread_engine_openai_only', sessionId: session.id, tier: String(tier || ''), source: fb.source, providerId: route.providerId, model: route.model });
    return route;
  }
  if (!valid) session.engineRoute = null;
  logEvent({ kind: 'steward_thread_no_openai_provider', sessionId: session.id, tier: String(tier || ''), globalRoute: current ? current.engine : '' });
  return null;
}

// ════════════════════════════════════════════════════════════════════════════
// 第 117 波 117l D2(27 号文 §11.9;用户第四轮走查第 1、6 条):递话按【目标状态】选通道。
//
// 修前只有一道判据:`activeChildren.has(sessionId)` → `steward.busy`,否则起一个新回合。两头都错:
//   · 线程正挂在 request_user_input 上等用户回答时,它在 activeChildren 里 —— 于是用户那句
//     「走 A」被当成「线程忙」原地退回,界面还说成「我正忙着上一件」(管家忙),而真相是线程在等他;
//   · 一旦那条判据没命中(回合刚收尾/竞态),`stewardLaunchTurn` → `runSessionTurn` 的
//     `if (activeChildren.has) stopSession('superseded')`(09:1343,2.0 主输入框的既有语义)会把
//     那个等回答的回合就地杀掉,`request_user_input` 变成 status:'failed',用户还没答的问题凭空消失。
//
// 单点判定 + 单点执行:13g 的 steward_thread_continue 与用户亲手打的话(13br,POST /api/chat/say)都走这里,
// 两个视角都不必再自己在 /api/steer 与 /api/chat/stream 之间猜。判定顺序固定:
//   answer(在等回答)> permission(在等批准)> queued(在仲裁器队列里排着)> steer(在跑)> turn(空闲)。
// 每一条都复用【既有】核心,不新造第二条通路:answer 走 decideIntervention(与 /api/chat/answer
// 同一条),steer 走 steerSessionCore(与 /api/steer 同一条),turn 走 stewardLaunchTurn。
// ════════════════════════════════════════════════════════════════════════════
// 117l-A1-fix (1):第五种目标状态 'queued'(在仲裁器队列里等着开跑)。它排在 steer 之前 ——
// 见 stewardRelayChannelFor 里那段头注。
// hunt2-steward ②:递话撞上「回合起步 / 收尾」窗口时最多等多久再重判(见 stewardRelayDeliver)。
const STEWARD_RELAY_SETTLE_WAIT_MS = 5000;

// 判定单点。只读内存注册表(04 的三张待决表)与活回合表,零写入、零文件读 —— 判定必须便宜,
// 它在每一次递话前都要跑一遍。用【内存】表而不是待决旁路账:旁路账里可能留着一条回合已经死掉的
// 陈旧 pending(那种待决没人能再答),拿它挡住递话等于把线程锁死;内存表里有 = 此刻真的有人在等。
function stewardRelayChannelFor(sessionId) {
  const sid = safeSessionId(sessionId);
  if (!sid) return { channel: 'turn' };
  for (const [qid, entry] of pendingQuestions) {
    if (!entry || entry.sessionId !== sid || entry.commandApplying) continue;
    const questions = Array.isArray(entry.questions) ? entry.questions : [];
    return { channel: 'answer', questionId: String(qid), questions, onCard: questions.some(questionNeedsCard) };
  }
  for (const [rid, entry] of pendingPermissions) {
    if (!entry || entry.sessionId !== sid || entry.commandApplying) continue;
    return { channel: 'permission', pendingId: String(rid), pendingType: 'permission' };
  }
  // 117l-A1-fix (1)(§11.9;主会话在真夹具上复核 A1 时撞出来的边界,是真丢数据):线程【已经排在
  // 仲裁器队列里、还没开跑】也是一种目标状态,而且它落在下面两道判据的缝里 —— 它不在 activeChildren
  // 里(09 的 activeChildren.set 在回合本体里,回合本体要等 10 拿到并发位之后才开始跑),也没有任何
  // 待决(有待决的回合根本不入队,见 stewardArbiterHasPending)。修前因此判成 turn -> stewardLaunchTurn
  // 又排一个回合;锁一放两个回合前后脚被放行,后一个在 09 的
  // `if (activeChildren.has) stopSession('superseded')` 里把前一个就地杀掉 —— 排队中那句话连同它的
  // 回合一起没了(实测 turn_start x2 / turn_kill superseded / 正文只剩第二句)。这正是 §11.9 D2 要
  // 杜绝的那种 supersede,只是换了个入口,所以判据加在这里、与另外四条同一处。
  // 判据用 13h 既有的同步只读单点 stewardArbiterWait:非 null 就是「此刻真的排在队里」。
  // 入队到 drain 首次判定之间有一个极短的窗口(条目已在队列、但马上会被放行),那一刻的递话也会被
  // 判成 queued —— 保守方向:让用户再说一遍,远好过丢掉一整个回合。
  const queuedWait = stewardArbiterWait(sid);
  // 前面一个都没有的「等并发位」多半只是刚入队、下一拍就放行:先当「正在起步」等一等,不急着说「还在排队」。
  if (queuedWait) return { channel: 'queued', wait: waitReasonFor({ pending: 0 }, queuedWait), ...(queuedWait.slot && !(Number(queuedWait.slot.ahead) > 0) ? { settling: true } : {}) };
  if (activeChildren.has(sid)) return { channel: 'steer' };
  // hunt2-steward ②:回合已经进了 10 runSessionTurn(turnSettlers 已登记)、但引擎还没把它登记进
  // activeChildren —— 起步那几个 await 的窗口,或 until-done 驱动器两回合之间的空档。此刻判成 turn 会
  // 让新回合在 09 里把它 superseded 掉;插话也还插不进去(没有活子回合接它)。与上面仲裁器排队同一个
  // 保守方向:判成 queued。settling:true 标出这是「回合正在起步/收尾」而不是真的在仲裁器里排队 ——
  // 这两个窗口都很短,执行单点(stewardRelayDeliver)会先等一小会儿再重判一次,不急着退回给用户。
  // (回合收尾那一段同样落在这里:09 先把回合移出 activeChildren,再做收尾的几次存盘。)
  if (turnSettlers.has(sid)) return { channel: 'queued', wait: null, settling: true };
  // 管家自己刚发起的回合还在起步(13k stewardLaunchingTurns,同步登记):同上,判成 settling,不再开第二个回合。
  if (stewardLaunchingTurns.has(sid)) return { channel: 'queued', wait: null, settling: true };
  return { channel: 'turn' };
}


// 执行单点。返回值就是工具/路由的稳定信封({ok:true,channel,…} 或 stewardFail(...))。
// person(3.2,只有 13br 给):这句话是用户亲手打的(工作台或管家右栏)。通道判定逐字相同;不同的只有三处 —— 附件也能进正在跑的
// 回合、可以带插话方式(queue | interrupt)、插不进去时原样交回引擎给的那个码(页面各有一句话)。
// asked        = 说这句话的时候,页面上摆着这条线程的哪几道题(编号)。不在里面的那道题他没有看见,这句话就不是它的回答 —— 「好,继续」
//                会答应一件他没读过的事。按钮替他说的话(重试、接着做)不带编号,从来不是回答。
// typedAsked   = 同一份清单,来自管家输入框里亲手打给线程的话(3.2.1)。没给 = 不是打的字(管家自己的按钮先把题摆给他看过)。
// asks         = 管家给的按钮是为哪道题做的(13p stewardBindAct)。那道题变了、答过了,或者做它的时候根本没有题而现在有了:不递。
// gone()       = 等的这一会儿里,说话的那个页面已经不在了(或他按了停止):什么都不递,话还在他的框里。
// launch 由调用方传进来(13g 的 stewardLaunchTurn 带着它自己的决策日志锚点与 requestMeta),
// 本函数不替它决定「新回合该带什么」—— 那是 13g 的既有语义,一个字都不动。
async function stewardRelayDeliver(input) {
  const o = (input && typeof input === 'object') ? input : {};
  const sid = safeSessionId(o.sessionId);
  const message = String(o.message == null ? '' : o.message);
  const title = String(o.title || '');
  if (!sid) return stewardFail('not_found', 'invalid sessionId');
  const files = Array.isArray(o.attachments) ? o.attachments : [];
  if (!message.trim() && !(o.person && files.length)) return stewardFail('invalid_request', 'message is required');
  let decided = stewardRelayChannelFor(sid);
  // hunt2-steward ②:「起步 / 收尾」窗口(见 stewardRelayChannelFor)只是一瞬:等那个回合收尾(或引擎
  // 把它登记进 activeChildren)再重判,至多 STEWARD_RELAY_SETTLE_WAIT_MS —— 收尾完了走 turn,起步完了走 steer。
  // 等不到才照 queued 退回。仲裁器排队(settling 不在)不等:那可能是几分钟。
  // 前面没人的「等并发位」只等一秒:刚入队的下一拍就放行,真在等位的不值得把每句话都拖上五秒。
  const settleSince = Date.now(), settleDeadline = settleSince + STEWARD_RELAY_SETTLE_WAIT_MS;
  while (decided.channel === 'queued' && decided.settling === true && Date.now() < (decided.wait ? settleSince + 1000 : settleDeadline)) {
    const settler = turnSettlers.get(sid);
    // 「刚发起、还没登记」的那一小段没有 settler 可等,只等定时器。修前这里给一个已完成的 Promise:循环在微任务里空转满 5 秒,
    // 整个服务什么都处理不了,那个标记也就摘不掉,最后还回一句「还在排队」(2026-12-22 用 CPU 采样抓到)。
    const pause = new Promise(resolve => { const t = setTimeout(resolve, 50); if (t && t.unref) t.unref(); });
    await (settler && settler.promise ? Promise.race([settler.promise.catch(() => {}), pause]) : pause);
    decided = stewardRelayChannelFor(sid);
  }
  if (o.person && o.gone?.()) return stewardFail('thread.page_gone', 'the page has gone');
  if (decided.onCard) return o.person ? stewardFail('thread.choose_on_card', '它在等你在卡片上作答,光打字它收不到,这句话没有发出去。', { channel: 'answer', questionId: decided.questionId })
    : stewardFail('choose_by_option', '是它连接的一个服务在问用户,答案只能由用户自己在那扇窗口里填,没有递过去。请用户去那条线程里答,不要替他答。', { channel: 'answer', sessionId: sid, questionId: decided.questionId });
  const seen = o.person ? (Array.isArray(o.asked) ? o.asked : []) : o.typedAsked;
  if (seen && decided.channel === 'answer' && !seen.includes(decided.questionId)) return stewardFail('thread.waits_answer', '它在等你回答一个问题,这句话没有发出去。先看一眼它问的是什么,再回答。', { channel: 'answer', questionId: decided.questionId });

  if (o.asks && (o.asks.id ? decided.channel !== 'answer' || decided.questionId !== o.asks.id || (Number((await stewardPendingRecord(sid, o.asks.id)).interventionVersion) || 0) !== o.asks.version : decided.channel === 'answer')) return o.asks.id
    ? stewardFail('question_changed', '这枚按钮答的那道题已经有答案了,或者换成了别的,这句话没有发出去。', { channel: decided.channel, sessionId: sid, questionId: o.asks.id })
    : stewardFail('thread.waits_answer', '它在等用户回答一个问题,而这枚按钮不是它的回答,这句话没有发出去。', { channel: 'answer', sessionId: sid, questionId: decided.questionId });

  if (files.length && decided.channel !== 'turn' && !(o.person && decided.channel !== 'answer')) {
    return stewardFail('attachment_channel_unsupported', '这条任务正在执行、排队或等你处理待决,附件还没递进去;请等它空闲后重试,或在线程里处理当前事项', { channel: decided.channel, sessionId: sid });
  }
  if (o.revision && decided.channel !== 'turn') return stewardFail('delivery_busy', '修订需要任务空闲,请处理当前运行或待决后重试', { sessionId: sid });
  if (decided.channel === 'answer') {
    // 129g(31 号文 §2.5):这一支是管家唯一一个【替用户说话】的出口 —— 递话时那句话是用户的原话,
    // 代答时那句话是管家自己编的,而线程分不出来(两者走同一条 decideIntervention,落到线程眼里
    // 都是「用户答了」)。所以闸咬在【通道】上,不咬在工具上:只要是管家说的(steward_thread_continue),
    // 落到这一支就要过这道门;用户亲手打的(person,13br)本来就是他自己在答,没有门。
    // 判据与执行不分家:门在这里、在通道已经定下来【之后】、在 decideIntervention 之前,于是
    // 「先探一次通道、再去投递」中间那个状态翻转的窗口(线程刚好这一刻才挂出提问)也盖得住。
    // guard 由调用方注入(13k 拿得到 config / 目标线程头 / 管家记忆库,13h 拿不到);没注入 = 既有行为。
    if (typeof o.answerGuard === 'function') {
      const refused = await o.answerGuard(decided);
      if (refused) return refused;
    }
    // 用户这句话【就是】那道提问的答案。走与 /api/chat/answer 逐字相同的核心(13d 的 decideIntervention
    // 命令核心 + 04 的 normalizeQuestionAnswer),于是 CAS 行、审计、回合唤醒三样一个不少。
    const spoken = typeof o.answerText === 'function' ? o.answerText(message) : message;
    const normalizedAnswer = normalizeQuestionAnswer({ content: spoken, answers: [] }, decided.questions);
    if (normalizedAnswer.content !== spoken) return stewardFail('invalid_request', '回答过长，未提交。请精简或引用文件。', {
      channel: 'answer', reason: 'answer_too_long', maxChars: normalizedAnswer.content.length,
    });
    if (o.person ? o.spoken === true : StewardHooks.currentTurnSpoken?.()) await DesktopHandsHooks.spoken?.(sid);      // 13by: before the turn goes on with it
    const result = await decideIntervention({
      missionId: sid,
      interventionId: decided.questionId,
      payload: { action: 'answer', normalizedAnswer },
      source: o.person ? 'legacy_question' : 'steward_relay', who: o.person ? 'you' : typeof o.answeredBy === 'function' ? o.answeredBy() : 'steward',   // 审计里与问答卡上的回答同一类:都是用户自己答的
      contractRequest: false,
    });
    if (!result || result.status !== 200) {
      return stewardFail('relay_failed', '这句话没能递成那道提问的答案(它可能刚刚超时或被别处答掉了)', {
        channel: 'answer', sessionId: sid, questionId: decided.questionId,
      });
    }
    logEvent({ kind: 'steward_relay', channel: 'answer', sessionId: sid, questionId: decided.questionId, source: String(o.source || 'steward_thread_continue') });
    return { ok: true, channel: 'answer', sessionId: sid, questionId: decided.questionId, undoRef: { kind: 'answer', sessionId: sid, questionId: decided.questionId } };
  }

  if (decided.channel === 'permission') {
    // 不代答。放行一个动作与回答一句话是两件事:前者要用户看着命令原文点头(§3.3 永久豁免的同一条精神)。
    return stewardFail('propose_required', '它在等你批准一个动作,先去批了再递话', {
      reason: 'pending_permission', channel: 'permission', sessionId: sid, pendingId: decided.pendingId,
    });
  }

  if (decided.channel === 'queued') {
    // 117l-A1-fix (1):不启动回合。也【不】把这句话挂到排队项上 —— 那要改仲裁器的队列形状
    // (entry 现在只有 sessionId/cwdKey/等待原因,没有「待递的话」这个概念),超出本轮;
    // 而在两者之间,诚实地退回来让用户再说一遍是唯一不丢数据的选择。
    // 人话里带上等待原因(与 steward_thread_status / 看板 / GET /api/missions 逐字同源的那个 label),
    // 用户才知道自己在等什么、什么时候该再说一次。
    const label = String((decided.wait && decided.wait.label) || '还没轮到它开跑');
    return stewardFail('steward.queued', `线程「${stewardSanitizeText(title) || sid}」还在排队(${label}),这句先没递进去;等它开跑后再说一次`, {
      channel: 'queued', sessionId: sid, wait: decided.wait || null,
    });
  }

  if (decided.channel === 'steer') {
    const held = typeof o.beforeSteer === 'function' ? await o.beforeSteer() : null;   // 读过外部内容的回合:标记先落到这条线程上
    if (held) return held;
    const outcome = await steerSessionCore({ sessionId: sid, text: message, ...(o.person ? { mode: o.mode, attachments: files, workRef: o.workRef, spoken: o.spoken } : { bySteward: true, spoken: StewardHooks.currentTurnSpoken?.() }) });
    if (o.person && outcome.kind === 'failure') return stewardFail(outcome.code, outcome.message, { channel: 'steer', params: outcome.detail, status: outcome.status });
    if (o.person && outcome.body.ok !== true) return stewardFail(outcome.body.error.code, outcome.body.error.message, { channel: 'steer' });
    if (outcome.kind === 'failure') return stewardFail('invalid_request', outcome.message, { channel: 'steer', ...outcome.detail });
    const body = (outcome && outcome.kind === 'json') ? outcome.body : null;
    if (body && body.ok === true) {
      logEvent({ kind: 'steward_relay', channel: 'steer', sessionId: sid, source: String(o.source || 'steward_thread_continue') });
      return { ok: true, channel: 'steer', sessionId: sid, queued: Number(body.queued) || 0, injected: body.injected === true, ...(o.person ? { steerId: body.steerId, mode: body.mode, queueId: body.queueId } : {}) };
    }
    // 插不进去(Claude legacy/print、队列满、引擎不支持)。这时候才是「忙」—— 而且要说清是【线程】忙。
    const why = stewardErrorDetail((body && body.error) || (outcome && outcome.message)) || '这一步不能插话';
    return stewardFail('steward.busy', `线程「${title || sid}」正忙且这一步不能插话:${stewardSanitizeText(why)}`, {
      channel: 'steer', sessionId: sid, reason: 'steer_ineligible',
    });
  }

  const launch = typeof o.launch === 'function' ? o.launch : null;
  if (!launch) return stewardFail('invalid_request', 'relay turn channel needs a launcher');
  const launched = await launch();
  if (launched && launched.ok === false) return launched;
  logEvent({ kind: 'steward_relay', channel: 'turn', sessionId: sid, source: String(o.source || 'steward_thread_continue') });
  return { ok: true, channel: 'turn', sessionId: sid, ...(launched && typeof launched === 'object' ? launched : {}) };
}

// ────────────────────────────────────────────────────────────────────────────
// acts 落定:用户点了一个按钮。tool 走 13g 的同一实现(同一门控、同一决策日志),
// dismiss 只记一行日志,open_thread 只回 sessionId(切换由 UI 完成)。
// ────────────────────────────────────────────────────────────────────────────
// 62 号第三轮 P1（失败与迟到响应保护）：递话超时后重发前要先核对上一次的回执。前端为「这一次递话」
// 生成一个 attemptId，同一个 attemptId 只执行一次；`check` 是只读回执查询，永远不会再次执行。
// 账本只在内存、有界、十分钟过期：进程重启后旧 attemptId 不再等于「已执行」——界面本来就只说「未确认」。
const STEWARD_ACT_ATTEMPT_LIMITS = Object.freeze({ entries: 256, ttlMs: 10 * 60 * 1000 });
const stewardActAttempts = new Map();   // attemptId -> { at, result }
const stewardActInflight = new Map();   // attemptId -> { signature, promise }：并发同 id 共用一次执行
let stewardActReceiptFloor = 0; // Missing receipts older than any eviction cannot prove non-execution.
function stewardActAttemptId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : '';
}
function stewardActAttemptPrune(now) {
  const forget = id => { stewardActReceiptFloor = Math.max(stewardActReceiptFloor, stewardActAttempts.get(id).at); stewardActAttempts.delete(id); };
  for (const [id, row] of stewardActAttempts) if (now - row.at > STEWARD_ACT_ATTEMPT_LIMITS.ttlMs) forget(id);
  while (stewardActAttempts.size > STEWARD_ACT_ATTEMPT_LIMITS.entries) forget(stewardActAttempts.keys().next().value);
}
async function stewardRunAct(act, config, attempt) {
  const attemptId = stewardActAttemptId(attempt && attempt.attemptId);
  const check = Boolean(attempt && attempt.check === true);
  // 回执查询必须带合法 attemptId：否则它会被当成一次真实执行（那正是「核对」绝不能做的事）。
  if (check && !attemptId) return stewardFail('invalid_request', 'checkAttempt needs a valid attemptId');
  const now = Date.now();
  const window = attempt && attempt.window;
  if (window && !attemptId) return stewardFail('invalid_request', 'attemptWindow needs a valid attemptId');
  const sameInstance = window && window.serverInstanceId === OVERLAY_ID;
  const validWindow = sameInstance && Number.isFinite(window.issuedAt) && Number.isFinite(window.expiresAt) && window.issuedAt <= now && window.expiresAt === window.issuedAt + STEWARD_ACT_ATTEMPT_LIMITS.ttlMs && now < window.expiresAt;
  const origin = attempt?.origin;
  const signature = attemptId && !check ? crypto.createHash('sha256').update(JSON.stringify(origin === undefined ? act ?? null : [act, origin])).digest('hex') : '';
  if (attemptId) {
    stewardActAttemptPrune(now);
    const prior = stewardActAttempts.get(attemptId);
    // 只读回执：告诉前端「这一次到底执行过没有」，绝不触发第二次执行。
    if (check) {
      const inflight = stewardActInflight.has(attemptId);
      const known = !window || sameInstance;
      const state = known && prior ? 'applied' : known && inflight ? 'inflight' : validWindow && window.issuedAt > stewardActReceiptFloor ? 'not_applied' : 'unknown';
      return { ok: true, kind: 'attempt_check', applied: state === 'applied' ? true : state === 'not_applied' || !window ? false : null, state,
        serverInstanceId: OVERLAY_ID, window: { serverInstanceId: OVERLAY_ID, issuedAt: now, expiresAt: now + STEWARD_ACT_ATTEMPT_LIMITS.ttlMs }, ...(state === 'applied' ? { executedAt: new Date(prior.at).toISOString() } : {}) };
    }
    if (window && !sameInstance) return stewardFail('attempt_unknown', '服务已重启，请先核对目标任务；这次递送不会自动重发');
    if (prior) {
      if (prior.signature !== signature) return stewardFail('invalid_request', '这次递送的目标或内容已变化,请作为新的一次发送');
      return { ...prior.result, replayed: true, executedAt: new Date(prior.at).toISOString() };
    }
    // 先查后写之间隔着真实 I/O：同一 attemptId 的并发请求必须共用同一次执行，不能各自跑一遍。
    const inflight = stewardActInflight.get(attemptId);
    if (inflight) {
      if (inflight.signature !== signature) return stewardFail('invalid_request', '这次递送的目标或内容已变化,请作为新的一次发送');
      return { ...await inflight.promise, replayed: true };
    }
    if (window && (!validWindow || window.issuedAt <= stewardActReceiptFloor)) return stewardFail('attempt_unknown', '回执窗口已失效，请先核对目标任务；不能证明这次尚未执行');
  }
  const run = origin === undefined ? stewardRunActOnce(act, config) : stewardRunLaunchProposal(act, config, origin);
  if (!attemptId) return run;
  // 执行前先占用 attemptId，并发的那一份 await 同一条链；只有真的执行成功才落账，失败不占 id。
  const shared = run.then(result => {
    if (result && result.ok === true && result.executed !== false) {
      stewardActAttempts.set(attemptId, { at: Date.now(), result, signature });
      stewardActAttemptPrune(Date.now());
    }
    return result;
  }).finally(() => {
    if (stewardActInflight.get(attemptId)?.promise === shared) stewardActInflight.delete(attemptId);
  });
  stewardActInflight.set(attemptId, { signature, promise: shared });
  return shared;
}
// 同一枚按钮在不同窗口可能带不同 attemptId。只认落盘那条回复的原始索引与完整提案，
// 不凭标题、最后一条回复或客户端声称的线程编号认领回执。旧客户端不带 origin，沿用原流程。
function stewardLaunchStamp(session, act, origin) {
  const matches = session?.messages?.filter(m => m?.role === 'assistant' && m.createdAt === origin.createdAt);
  if (matches?.length !== 1) return null;
  const stamp = matches[0].steward;
  return Array.isArray(stamp?.acts) && configValueEquals(stamp.acts[origin.index], act) ? stamp : null;
}
function stewardLaunchAction(act, outcome, originIndex) {
  const r = outcome?.result;
  if (!r?.sessionId || !(r.ok === true && r.dispatch === 'accepted' || r.reason === 'launch_unconfirmed')) return null;
  // 不复制 args、原话、问题、工作区、错误正文或撤回凭据。
  const { ok, sessionId, missionId, kind, reason, created, error, tier, dispatch } = r;
  const engine = r.engine && { providerId: r.engine.providerId, model: r.engine.model };
  return { tool: act.tool, label: stewardActLabel(act.tool, {}), originIndex,
    result: { ok, sessionId, missionId, kind, reason, created, error, tier, dispatch, engine } };
}
async function stewardRunLaunchProposal(act, config, origin) {
  const invalid = () => stewardFail('invalid_request', '找不到对应的原始提案，请刷新管家对话后重试');
  if (!origin || typeof origin.createdAt !== 'string' || !origin.createdAt || origin.createdAt.length > 40
      || !Number.isSafeInteger(origin.index) || origin.index < 0 || act?.kind !== 'tool'
      || !['steward_thread_new', 'steward_quick_ask'].includes(act.tool)) return invalid();
  // 冒号不在 attemptId 字符集内。先占用再读盘，直到回执写回后才释放。
  const key = 'proposal:' + origin.createdAt + ':' + origin.index;
  const signature = crypto.createHash('sha256').update(configCanonicalJson(act)).digest('hex');
  const inflight = stewardActInflight.get(key);
  if (inflight) return inflight.signature === signature ? { ...await inflight.promise, replayed: true } : invalid();
  const run = async () => {
    const stamp = stewardLaunchStamp(await loadSession(STEWARD_SESSION_ID), act, origin);
    if (!stamp) return invalid();
    const find = row => row.actions?.find(a => a.originIndex === origin.index && a.tool === act.tool);
    const replay = row => ({ ok: true, kind: 'tool', tool: act.tool, executed: row.result.ok === true, result: row.result, replayed: true });
    const previous = find(stamp);
    if (previous) return replay(previous);
    // 线程已建但短暂写盘失败时，下一次只补存这张精简回执，不再开线程。
    stewardActAttemptPrune(Date.now());
    const pending = stewardActAttempts.get(key);
    if (pending && pending.signature !== signature) return invalid();
    const outcome = pending ? replay(pending.result) : await stewardRunActOnce(act, config);
    const row = pending?.result || stewardLaunchAction(act, outcome, origin.index);
    if (!row) return outcome;
    try {
      const written = await mutateSession(STEWARD_SESSION_ID, fresh => {
        const target = stewardLaunchStamp(fresh, act, origin);
        if (!target || find(target)) return { abort: false };
        target.actions = [...(target.actions || []), row];
        return { value: true };
      }, { writer: 'steward_launch_proposal' });
      stewardActAttempts.delete(key);
      const last = stewardRunnerRuntime.lastReply;
      if (written.ok && last?.createdAt === origin.createdAt && configValueEquals(last.acts?.[origin.index], act) && !find(last)) {
        last.actions = [...(last.actions || []), row];
      }
    } catch (error) {
      stewardActAttempts.set(key, { at: Date.now(), signature, result: row });
      stewardActAttemptPrune(Date.now());
      logEvent({ kind: 'steward_launch_receipt_not_saved', code: String(error?.code || 'unavailable') });
    }
    return outcome;
  };
  const promise = run().finally(() => stewardActInflight.delete(key));
  stewardActInflight.set(key, { signature, promise });
  return promise;
}
async function stewardRunActOnce(act, config) {
  const raw = (act && typeof act === 'object') ? act : {};
  const kind = String(raw.kind || (raw.tool ? 'tool' : ''));
  if (kind === 'dismiss') {
    logEvent({ kind: 'steward_act_dismissed', labelLen: String(raw.label || '').length });
    return { ok: true, kind: 'dismiss' };
  }
  if (kind === 'open_thread') {
    const sid = safeSessionId(raw.sessionId);
    if (!sid) return stewardFail('invalid_request', 'open_thread act needs a valid sessionId');
    return { ok: true, kind: 'open_thread', sessionId: sid };
  }
  if (kind !== 'tool') return stewardFail('invalid_request', `unknown act kind: ${stewardSanitizeText(kind)}`);
  const tool = String(raw.tool || '');
  const hookKey = STEWARD_ACTION_HOOKS[tool];
  if (!hookKey) return stewardFail('not_allowed', `${stewardSanitizeText(tool)} 不能作为 act 执行`);
  const ensured = await ensureStewardSession(config);
  if (!ensured.ok) {
    const refused = stewardFail(ensured.error, ensured.message || 'steward engine is unsupported', { params: ensured.params });
    // 管家的会话这一刻读不了:肯定什么都没做,按「没办成」回,按钮留着可以再按(回成 HTTP 错误,页面只会说「不知道做没做」)。
    return isStorageFailure({ code: ensured.error }) ? { ok: true, kind: 'tool', tool, executed: false, result: refused } : refused;
  }
  const args = (raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args)) ? raw.args : {};
  // 这枚按钮是哪一回合提的:那一回合读过网页、文件的话,标记跟着这次动作走。只认会话里存着的那份,不信界面传回来的。
  const actTaint = [...new Set((ensured.session.messages || []).filter(m => m?.steward?.taintedBy && (m.steward.acts || []).some(one => one?.tool === tool && configValueEquals(one.args || {}, args))).flatMap(m => m.steward.taintedBy))];
  // 用户【亲自】按下的按钮:自理清单不适用(那是「管家该不该主动做」的清单),但目标线程权限与
  // 永久豁免清单照旧由 13g 内部裁决 —— 管家不会因为用户点了一下就获得放宽权限的能力。
  // 116-2e:`userPressed` 的【唯一】来源就是这一行 —— 用户在界面上亲手按下了这个按钮。
  // 配置和技能确认、桌面权限放宽与手动重跑读取它。读点由 06i 契约与 steward-tools.static ⑦ 锁定。
  // 116-3 P0-2:trigger:'user' —— 用户就站在这个按钮前面,线程族的「无人值守」闸门不适用。
  // 它与 userPressed 是两件不同的事:trigger 说的是「用户在不在场」,userPressed 说的是
  // 「这一次操作是不是用户亲手按的」。
  // raw.typed:这不是管家给的按钮,是用户在输入框里选了线程、亲手打的一句话;asked 是那一刻页面上摆着的题。
  const typedAsked = raw.typed === true ? (Array.isArray(raw.asked) ? raw.asked.slice(0, 50).map(String) : []) : null;
  const asks = { id: String(raw.asks?.id || ''), version: Math.max(0, Number(raw.asks?.version) || 0) };   // 13p stewardBindAct; a button without it was made for no question
  const scheduleConfirmed = tool === 'steward_schedule_create' && raw.scheduleFullAutoConfirmed === true;
  const result = await StewardHooks[hookKey](args, { session: ensured.session, sessionId: ensured.session.id, config, trigger: 'user', userPressed: true, ...(scheduleConfirmed ? { scheduleConfirmed } : {}), ...(typedAsked ? { typedAsked } : { pressedFor: asks }), ...(actTaint.length ? { actTaint } : {}), ...(typeof raw.bound?.id === 'string' ? { boundId: raw.bound.id } : {}) });   // boundId: which plan was shown; the plan itself is in his thread (13k1)
  // 按钮【被执行了】就是 ok:true —— 工具自己的稳定信封(propose_required / not_found / version_conflict …)
  // 原样放在 result 里交给界面去说人话。只有 act 本身不合法(未知 kind、非管家工具、开关关)才是 4xx:
  // 把「工具说不行」翻译成 HTTP 错误会让前端分不清「按钮坏了」和「这件事不该这么做」。
  return { ok: true, kind: 'tool', tool, executed: !!(result && result.ok !== false), result };
}
