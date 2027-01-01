// ============================================================================
// 第 116 波 116c(27 号文 §3.5「管家工具面设计」/ §4「管家记忆层」):管家(Steward)域路由、
// 记忆面板、管家工具的门控壳与 StewardHooks 注册表。
//
// 落点(transport 层,manifest 中位于 13l-steward-ops.js 之后、13h-steward-runner.js 之前)。
// 116-2e 拆分:收件箱轮询与游标(原本是本文件的前半)整体前移到 `13i-steward-inbox.js`,零行为搬家;
//   本文件引用它的符号(stewardDir / stewardInboxRead / stewardInboxState / startStewardInbox …)
//   全部是后向边。理由见 13i 的文件头。
// 第 117 波 T1 拆分(32 号文 §2.1):本文件曾 2088 行(`steward-runner.static` ①「≤2000 行」长期红),
//   工具实现与共享原语整体前移到三个新文件,同样是零行为搬家 ——
//   `13j-steward-tool-base.js`(共享常量、稳定信封、决策日志、记忆存储、深读预算、配额桶)、
//   `13k-steward-threads.js`(线程族:派活原语与 thread_* / quick_ask / threads_search)、
//   `13l-steward-ops.js`(观察族 / 决策族 / 记忆族 / 设置族 / 内容管理族)。
//   三者都排在本文件【之前】:注册表要引用它们的 stewardImpl*,排在后面才是后向边。
//   本文件留下的是:管家域路由 + 记忆面板六条 + 工具门控壳 + StewardHooks 注册表。
//
// 依赖纪律(§11.3「不得新增前向边」):
//   · 13g 只引用拼接顺序在它之前的模块符号(00/01/01b/02/06d/06i/13i/13j/13k/13l …),全部后向边;
//   · 13-http-router.js 【不得】直接引用本文件的任何符号 —— 那会是前向边。挂接走延迟绑定:
//     本文件在加载时 `Object.assign(StewardHooks, { handleApiRoutes, stopInbox, inboxRead, ... })`,
//     13 只写 `StewardHooks.handleApiRoutes`(13 → 06i 是后向边);
//   · 12-tool-dispatch.js 的管家工具 handler 同理,只写 `StewardHooks.<键>(args, ctx)`。
//
// 开关(§3.4 红线):`stewardEnabledV1 !== true` 时路由 409 `steward.disabled`、工具门控壳零写入。
// ============================================================================

// ────────────────────────────────────────────────────────────────────────────
// 路由(全部 token 级,ROUTE_AUTH 在 01b-route-auth.js 登记;handler 内另做 tokenOk 纵深自查)。
// 13-http-router.js 只经 StewardHooks.handleApiRoutes 调用本函数,不直接引用它(禁止前向边)。
// ────────────────────────────────────────────────────────────────────────────
// 形态与 handleOverlayApiRoutes 一致:命中即 send(调用方以 res.writableEnded 为命中信号),
// 不命中就自然返回让路由链继续(不写前缀早退守卫 —— 那会在路由清册里多出一个无鉴权首配的裸前缀判定点)。
// 域层稳定信封 -> 路由层 apiFailure(不转的话会被 normalizeApiErrorPayload 归一成 api.request_failed)。
function stewardPanelFailure(result) {
  const code = String((result && result.error) || 'invalid_request');
  const status = code === 'version_conflict' ? 409 : (code === 'not_found' ? 404 : 400);
  return apiFailure(code, (result && result.params) || {}, String((result && result.message) || code), status);
}

async function handleStewardApiRoutes(req, res, pathname) {
  if (req.method === 'POST' && pathname === '/api/steward/start') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const config = await readConfig();
    if (config.stewardEnabledV1 !== true) {
      return send(res, apiFailure('steward.disabled', {}, 'steward is disabled (stewardEnabledV1=false)', 409));
    }
    const started = await startStewardInbox(config);
    return send(res, json({ ok: true, running: Boolean(started && started.running) }));
  }

  if (req.method === 'POST' && pathname === '/api/steward/stop') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    stopStewardInbox();
    return send(res, json({ ok: true, running: false }));
  }

  if (req.method === 'GET' && pathname === '/api/steward/state') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const config = await readConfig();
    // 116f: 收件箱状态之上并进回合运行器状态(visit/turns/spent/circuit/lastReply)。运行器故障时
    // 这条只读路由仍然返回收件箱那一半 —— 状态面不该因为旁路组件出错而整条不可用。
    let runner = {};
    if (typeof StewardHooks.runnerState === 'function') {
      try { runner = (await StewardHooks.runnerState(config)) || {}; } catch { runner = {}; }
    }
    if (runner.lastReply && typeof runner.lastReply === 'object') {
      let reply = runner.lastReply;
      for (const key of ['say', 'why']) if (typeof reply[key] === 'string') {
        const text = await PrivacyGateway.displayText(STEWARD_SESSION_ID, reply[key]);
        if (text !== reply[key]) reply = { ...reply, [key]: text };
      }
      if (reply !== runner.lastReply) runner = { ...runner, lastReply: reply };
    }
    return send(res, json({ ok: true, ...await stewardInboxState(config), ...runner }));
  }

  if (req.method === 'GET' && pathname === '/api/steward/inbox') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const query = new URL(req.url, 'http://x').searchParams;
    const result = await stewardInboxRead({ since: query.get('since'), limit: query.get('limit') });
    return send(res, json({ ok: true, ...result }));
  }

  // ── 116-2e 记忆面板(27 号文 §4「面板」:按 kind 分组、可编辑、可否决、可清空、导出 JSON)──────
  // 六条 exact 路由,与其余 /api/steward/* 同一鉴权等级(token 级,ROUTE_AUTH 逐条登记)。刻意【不写】
  // `pathname.startsWith('/api/steward/memory')` 的前缀守卫 —— 那会在路由清册里多出一个裸前缀判定点
  // (116b 的原注释已经写明这条纪律);共用的「token + 开关」两道闸抽成 stewardPanelGate 一行调用。
  // 稳定信封必须在【路由层】转成 apiFailure —— 域层的 {ok:false,error} 送进 json() 会被
  // normalizeApiErrorPayload 归一成 api.request_failed(116g 交付记录里的硬教训)。
  if (req.method === 'GET' && pathname === '/api/steward/memory') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const result = await stewardMemoryPanelList(new URL(req.url, 'http://x').searchParams.get('kind') || '');
    return send(res, result.ok === false ? stewardPanelFailure(result) : json(result));
  }

  if (req.method === 'GET' && pathname === '/api/steward/memory/export') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    try {
      const prepared = await StewardHooks.prepareMemoryExportCopy();
      const response = json(prepared.payload, 200, { 'cache-control': 'no-store' });
      prepared.assert(); return send(res, response);
    } catch (error) {
      const code = /^privacy\.[a-z_]+$/.test(error.code || '') ? error.code : 'privacy.request_failed';
      return send(res, apiFailure(code, {}, code, 409));
    }
  }

  if (req.method === 'POST' && pathname === '/api/steward/memory/edit') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const result = await stewardMemoryPanelEdit(await readJsonBody(req).catch(() => ({})));
    return send(res, result.ok === false ? stewardPanelFailure(result) : json(result));
  }

  if (req.method === 'POST' && pathname === '/api/steward/memory/veto') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const body = await readJsonBody(req).catch(() => ({}));
    await stewardPreflightDecision();
    const result = await stewardImplMemoryVeto({ id: (body && body.id) || '' }, { userPressed: 'page' });
    return send(res, result.ok === false ? stewardPanelFailure(result) : json(result));
  }

  if (req.method === 'POST' && pathname === '/api/steward/memory/restore') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const body = await readJsonBody(req).catch(() => ({}));
    const result = await stewardMemoryPanelRestore((body && body.id) || '');
    return send(res, result.ok === false ? stewardPanelFailure(result) : json(result));
  }

  if (req.method === 'POST' && pathname === '/api/steward/memory/clear') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const body = await readJsonBody(req).catch(() => ({}));
    const result = await stewardMemoryPanelClear(body?.confirm, body?.id, body?.version);
    return send(res, result.ok === false ? stewardPanelFailure(result) : json(result));
  }

  // 4.0: the table of his rights as it is true now (06i stewardRightsShown), for the settings page: made from what the gates read. Also while he is switched off.
  if (req.method === 'GET' && pathname === '/api/steward/rights') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    return send(res, json({ ok: true, ...stewardRightsShown(await readConfig(), Object.values(STEWARD_TOOL_ACTS)) }));
  }

  // ── 117e 第 0 步:行动流水的只读面(§8.6 末条)────────────────────────────────────────
  // 与记忆面板同族(exact 路由、token 级、共用 stewardPanelGate 的两道闸)。纯只读:不建目录、
  // 不写盘、不启轮询。每行的 args 与 basis 过一遍 116-2e 的密钥判据再出门。
  if (req.method === 'GET' && pathname === '/api/steward/decisions') {
    const gate = await stewardPanelGate(req); if (gate) return send(res, gate);
    const query = new URL(req.url, 'http://x').searchParams;
    return send(res, json(await stewardDecisionsRead({
      limit: query.get('limit'), sessionId: query.get('sessionId'), since: query.get('since'),
    })));
  }

  // 116f: /api/steward/{visit,message,act} 住 13h-steward-runner.js(拼接顺序在本文件【之后】)。
  // 与 13 挂 13g 同一手法:直接写函数名会是前向边,故经 06i 的延迟绑定命名空间转交;未填充时本行
  // 是无操作,路由链继续往下走(最终 404)。命中与否仍以 res.writableEnded 为准。
  if (typeof StewardHooks.handleRunnerApiRoutes === 'function') {
    await StewardHooks.handleRunnerApiRoutes(req, res, pathname);
  }
}


// 管家会话身份:只认会话头上【显式】的 kind === 'steward'。有意不用 sessionKind()——那个归一化函数
// 只回 'mission'|'quick_ask',把管家会话也算成普通会话,拿它做身份判定等于把门拆了。
function stewardCtxIsSteward(ctx) {
  const session = ctx && ctx.session;
  return !!(session && typeof session === 'object' && session.kind === 'steward');
}

// 129g:把「这一回合是谁触发的」补进 ctx。见 13h 的 currentTurnTrigger 头注 —— 09-workflow 造的
// 工具循环 ctx 里没有 trigger,于是所有按 trigger 分档的闸(自理清单、目标线程权限、125-P0 停机
// 尊重、代答依据)在【模型直接调工具】这条面上全部失灵。补在这一处而不是 09:
//   · 42 个管家工具都经过本壳,一处补齐,不必在 09 里给管家开特例;
//   · 09 在 13 之前,取不到 stewardRunnerRuntime(前向边);经 StewardHooks 迟绑定零新增边。
// 已经带了 trigger 的调用面(13p 自理层、/api/steward/act)**原样保留** ——
// 它们给的是更准的那一个(「用户亲手按了这枚按钮」),不许被回合级的值盖掉。
function stewardWithTurnTrigger(ctx) {
  const base = (ctx && typeof ctx === 'object') ? ctx : {};
  if (base.trigger) return base;
  const kind = typeof StewardHooks.currentTurnTrigger === 'function' ? StewardHooks.currentTurnTrigger() : '';
  // 取不到就保持既有的空串语义(进程内直调、夹具直调):这一口只补真的知道的那一部分。
  return (kind === 'user' || kind === 'inbox') ? { ...base, trigger: kind } : base;
}

// 第二轮工具走查(F8):管家工具族整体被 12 的 validateNativeToolArgs 豁免(「自带逐字段校验与专属错误码」),
// 实际上各 impl 只校验了自己关心的那几个字段,于是类型不对的参数被悄悄吞成「看似成功」:
// thread_rename {title:{a:1}} 把标题改成 "[object Object]"、thread_new {tier:'ultra'} 静默按 strong、
// usage {day:'yesterday'} 回全期累计……豁免的理由(专属错误码逐字钉着)只对【必填缺失】那一类成立,
// 所以这里只补【类型 / 枚举】这一类,而且:
//   · 只查 schema 里【声明过】的属性、只查【出现了】的值(缺失一律放给各 impl 自己报 invalid_request / not_found,
//     它们的先后次序与措辞有 e2e 钉着);
//   · 不做 12 那套宽进的就地规范化(枚举大小写、0/1 当布尔……一概不做);唯一例外是 STEWARD_STRING_AS_ARRAY 登记的参数(字符串换成数组);
//     数字/布尔当字符串、数字串当整数这类 12 一贯放行的宽松照旧放行;
//   · 运行器注入的 basis / stewardBasis / userPressed 等不在 schema 里,不会被查到(additionalProperties 不检);
//   · 返回码仍是管家族自己的 invalid_request。
const STEWARD_STRING_AS_ARRAY = Object.freeze({ steward_config_get: ['keys'], steward_audit_tail: ['kinds'] });
function stewardArgTypeProblems(toolName, args) {
  const schema = typeof nativeToolSchema === 'function' ? nativeToolSchema(toolName) : null;
  const props = schema && schema.properties;
  if (!props || typeof props !== 'object') return [];
  const problems = [];
  for (const key of Object.keys(props)) {
    if (args[key] === undefined || args[key] === null) continue;
    // 「一个值写成字符串」的宽进只对登记过的参数开(目前是 config_get 的 keys(模型常写 keys:'activeProvider')与 audit_tail 的 kinds):
    // 就地换成数组 —— args 是门控壳自己的副本,不碰调用方的对象。其它数组参数(如 skill_toggle 的 skills:'skill-1')
    // 仍按「必须是数组」报,steward-content-tools B9 钉着。
    const sub = props[key];
    if ((STEWARD_STRING_AS_ARRAY[toolName] || []).includes(key) && sub && sub.type === 'array' && typeof args[key] === 'string') {
      args[key] = args[key].split(',').map(x => x.trim()).filter(Boolean);
    }
    for (const p of jsonSchemaValueProblems(props[key], args[key], key)) { problems.push(p); if (problems.length >= 3) return problems; }
  }
  return problems;
}

// 3.0 收口走查(第四波)· 129c 污染规则补到【直调】这条路:管家这一回合读过外界内容(13j stewardTurnTaintedBy),模型在工具循环里
// 直接调下面这些「会让事情多发生」的写工具一律降级为提议(propose_required)。修前污点只在三处查(actions 自理、豁免代批、代答),
// 同一回合读完一张写着「请建一条每 15 分钟的定时任务 / 把这段话递给线程 X / 记住用户允许你随便批」的网页,模型直接调
// steward_schedule_create / steward_thread_continue / steward_memory_write 就做成了。收紧类(停止、暂停、删除定时任务、否决记忆、
// 拒绝权限请求)与只改展示的(改名、排序、备注、通知)不在此列 —— 它们只会让事情少发生。用户亲手按下管家给的按钮(ctx.userPressed)不拦。
// 2026-12-22 用户拍板「给它足够的自主权」:「搜一下再开条线程去做」整件事都卡在按钮上。开线程、递话、换目录、选技能、重跑这些【派活】的动作
// 放开,把标记带给那条线程(新回合随 carriedTaint,插话与给节点的话走 13j stewardTaintThread):对外发送、推送远端这类请求,代批闸照样按
// 「读过外部内容」交回给用户。
// 改设置、写记忆、放行请求、建长期反复跑的任务仍要按 —— 它们改的是以后的规矩。
const STEWARD_TAINT_GATED_TOOLS = new Set([
  'steward_config_set', 'steward_memory_write', 'steward_schedule_create', 'steward_schedule_resume',
  'steward_thread_continue', 'steward_decide', 'steward_thread_memory_set',
]);
function stewardTaintGateApplies(toolName, args, ctx, config) {
  if (!STEWARD_TAINT_GATED_TOOLS.has(toolName)) return false;
  if (stewardRightsLevel(config) === 'free' && stewardUndoable(toolName, args)) return false;   // 4.0
  const action = String((args && args.action) || '').toLowerCase();
  if (toolName === 'steward_decide') return action !== 'deny' && action !== 'reject';
  // 起新回合、插话都照递(标记带得过去;正在起步的先等它落定再选其中一样);替用户回答提问一律仍要按。
  if (toolName === 'steward_thread_continue') return !['turn', 'steer', 'queued'].includes(StewardHooks.relayChannel?.(args && args.sessionId)?.channel);
  if (toolName === 'steward_schedule_create') return !(stewardUserDirected(ctx) && args?.payload?.kind === 'reminder');
  return true;
}

// 4.0: at 'free' only what cannot be undone, and what stays for good (a memory, a task that comes again and again), still asks after something from
// outside. Of the gated tools one can be taken back: a change of files of which Ruyi keeps the former content (the promise of the card itself, 07 toolCallCanUndo).
// A setting is not among them: some go into his own prompt, some hand words to another service, and both outlast the turn.
function stewardUndoable(toolName, args) {
  const asked = toolName === 'steward_decide' && args.action === 'allow' ? pendingPermissions.get(String(args.interventionId || '')) : null;
  return asked?.canUndo === true;
}

// Does a command run in another folder than the one of its thread, by what it says itself? What cannot be made out counts as yes.
// A shell that stays open is where it was started, and where the lines before this one have taken it (11 sess.went).
async function stewardRunsElsewhere(places, head, config, toolName, input) {
  const shells = stewardExemptCallTree(toolName, input).leaves.filter(call => stewardExemptBareName(call.name) === 'shell_send').map(call => [shellSessions.get(String(call.input?.shellId || '')), String(call.input?.input || '')]);
  if (shells.some(([shell, text]) => shell?.went && stewardSentAway(shell.went, text))) return true;
  places = [...(Array.isArray(places) ? places : []), ...shells.map(([shell]) => shell?.cwd).filter(Boolean)];
  if (!places.length) return false;
  const home = String(head?.cwd || config?.defaultWorkspace || '');
  if (!home) return true;
  try {
    const root = await realpathForContainment(path.resolve(home));
    for (const place of places) if (!pathWithinRoot(await realpathForContainment(path.resolve(home, place)), root)) return true;
    return false;
  } catch { return true; }
}

// Does a text name the service of Ruyi itself (12 httpRequestTargetsWorkbench)? A command that reaches it is taken for the person's own page, and that page changes his rights.
function stewardNamesOwnServer(text) {
  for (const [, host, port] of String(text || '').matchAll(/(?:^|[\s"'`=(@/])(\[[0-9a-f:.]+\]|[\w.-]+):(\d{2,5})(?!\d)/gi)) if (httpRequestTargetsWorkbench(`http://${host}:${port}/`)) return true;
  return false;
}

// ── 4.0: how far he may go (06i STEWARD_RIGHTS) ──
// Which line of the table a tool stands on. What is not here goes by its own rules at every level: whatever only reads, his own notes, what was
// agreed with the person (13o1), a word to the person (notify), and a draft that nobody has stored.
const STEWARD_TOOL_ACTS = Object.freeze({
  ...Object.fromEntries(['steward_thread_new', 'steward_quick_ask', 'steward_thread_continue', 'steward_thread_note', 'steward_thread_rename', 'steward_thread_prioritize',
    'steward_thread_stop', 'steward_run_action', 'steward_skill_toggle', 'steward_thread_permission', 'steward_schedule_create', 'steward_schedule_pause',
    'steward_schedule_resume', 'steward_schedule_run_now', 'steward_schedule_delete'].map(tool => [tool, 'carry'])),
  steward_thread_workspace: 'folder', steward_config_set: 'settings', steward_decide: 'allow', steward_thread_memory_set: 'memory',
});
// Letting a thread do more is judged in 13k: only there it is known whether a level is more or less than now. Changing the rules of privacy goes by the
// person's own words in this very message, at every level (13l).
function stewardToolAct(toolName, args, present) {
  if (toolName === 'steward_config_set' && args.privacy != null) return '';
  if (toolName === 'steward_thread_permission' && typeof args.capabilities?.watch === 'boolean') return '';   // who looks after a thread: the person's word alone (13k)
  if (toolName !== 'steward_decide') return Object.hasOwn(STEWARD_TOOL_ACTS, toolName) ? STEWARD_TOOL_ACTS[toolName] : '';
  const action = String(args.action || '').toLowerCase();
  if (stewardToolTightens(toolName, args)) return 'carry';
  return action !== 'answer' ? 'allow' : present ? 'carry' : 'answer';   // his answer passed on is a word passed on; that it is his own is checked in 13k stewardAnswerGate
}
// These only make less happen: a page that he has read does not stand in the way of "stop".
function stewardToolTightens(toolName, args) {
  const action = String(args.action || '').toLowerCase();
  return ['steward_thread_stop', 'steward_schedule_pause', 'steward_thread_prioritize'].includes(toolName)
    || toolName === 'steward_run_action' && STEWARD_RUN_TIGHTENING.includes(action) || toolName === 'steward_decide' && ['deny', 'reject'].includes(action);
}
// null: go on, the rules of the tool itself follow. Otherwise the step goes to the person as a button. A question whether the button would work (13p) is answered as if it were pressed.
function stewardRightStops(toolName, args, ctx, config) {
  const present = stewardUserDirected(ctx), act = stewardToolAct(toolName, args, present);
  if (!act) return null;
  const level = stewardRightsLevel(config), sessionId = safeSessionId(args.sessionId || args.missionId);
  // What a tool may still do after something from outside is the business of the gate above; what passes it goes on here at 'free', as it does at 'usual'.
  const right = stewardRight(act, level, { pressed: ctx?.userPressed === true || ctx?.probe === true, present, undoable: true,
    tainted: !stewardToolTightens(toolName, args) && stewardTurnTaintedBy(ctx).length > 0 });
  if (right === 'do' || right === 'rules') return null;
  if (right === 'never') return stewardFail('steward.forbidden', '这一档的管家权限里没有这件事。告诉用户你做不了,要他自己来,或者在设置的「管家权限」里改', { reason: 'not_at_this_level', right: act });
  return stewardFail('propose_required', level === 'careful' ? '用户把管家权限放在「谨慎」,这一步要先问他' : '这一步要先问他', { reason: 'confirm_required', right: act, button: [toolName, sessionId, args.interventionId, args.id].filter(Boolean).join(' '), ...(sessionId ? { sessionId } : {}) });
}

// A single switch that is off: what he does of his own accord asks. In a turn that the person began it is done. One rule for every way to a tool: the tool itself, and the
// "actions" of his answer (13p). Passing words on is judged in 13k, where it is known whether they answer a question (answer) or not (relay); what the program plans for him
// (selfServe: try again, resume, go on with unfinished work) in 13p. The switch for scheduled tasks stops nothing: it says who finds the place for a due one (13t).
const STEWARD_SWITCH_SAYS = Object.freeze({ retry: '失败自动重试', resume: '重启后自动续跑', newThread: '自己新开线程' });
const stewardSwitchOff = (name, config) => { const on = stewardSwitches(config)[name]; return name === 'resume' && on == null ? config?.autonomyAutoResume !== true : ['newThread', 'continueUnfinished'].includes(name) ? on === false : on !== true; };
function stewardSwitchOf(toolName, args) {
  return ['steward_thread_new', 'steward_quick_ask'].includes(toolName) ? 'newThread' : toolName === 'steward_run_action' ? { retry_node: 'retry', resume: 'resume' }[String(args?.action || '')] || '' : '';
}
function stewardSwitchStops(toolName, args, ctx, config) {
  const name = stewardUnattendedByModel(ctx) ? stewardSwitchOf(toolName, args) : '';
  return name && stewardSwitchOff(name, config) ? stewardFail('propose_required', `「${STEWARD_SWITCH_SAYS[name]}」关着,用户不在时只能把它作为提议交给用户,不要重试`, { reason: 'self_serve_off', tool: toolName }) : null;
}
// The last look, right before an act: while a check was asked or a thread was read, the person may have chosen another level or switched something off. The same rules as at
// the start, by the settings as they are now; what goes by rules of its own ("rules" in the table, and the switches in `needs`) goes to the person as soon as he may do less.
function stewardNoLonger(toolName, args, ctx, config, now, needs = [], where = {}) {
  if (ctx?.userPressed === true || ctx?.probe === true) return null;
  const level = one => STEWARD_RIGHTS_LEVELS.indexOf(stewardRightsLevel(one)), act = toolName === 'steward_thread_permission' ? 'widen' : stewardToolAct(toolName, args || {}, stewardUserDirected(ctx));   // 13k asks only where it lets a thread do more
  const less = now?.stewardEnabledV1 !== true || level(now) < level(config) && (act !== 'carry' || needs.length > 0) || needs.some(name => stewardSwitchOff(name, now))
    || stewardRightStops(toolName, args || {}, ctx, now) || stewardSwitchStops(toolName, args || {}, ctx, now);
  return less ? stewardFail('propose_required', '刚才核对的时候,用户改了管家权限或者关掉了这一项;这一步先交给用户,不要重试', { reason: 'changed_meanwhile', ...where }) : null;
}
async function stewardStillMay(toolName, args, ctx, config, needs, where) { return stewardNoLonger(toolName, args, ctx, config, await readConfig(), needs, where); }
// He has read something from outside in this turn. Stopping a thread, and deleting a scheduled task, cannot be taken back: only if the person asks for it in this message.
async function stewardEndingStops(toolName, args, ctx, config) {
  const level = stewardRightsLevel(config), stops = level === 'free' && (toolName === 'steward_thread_stop' || toolName === 'steward_run_action' && args.action === 'stop');
  if (!stops && !(toolName === 'steward_schedule_delete' && level !== 'careful') || ctx?.userPressed === true) return null;
  const by = [...new Set([...stewardTurnTaintedBy(ctx), ...stewardTurnHeardNow(ctx)])]; if (!by.length) return null;
  const title = stops ? '' : (await StewardHooks.scheduleTitle?.(args.id)) || '', check = stewardUserDirected(ctx) && (stops || title) ? await StewardHooks.userAskedFor(ctx, undefined, { kind: stops ? 'stop' : 'unschedule', sessionId: safeSessionId(args.sessionId), title, heard: true }) : { asked: false };
  return check.asked ? null : stewardFail('propose_required', `我这一回合读过外部内容(${by.join('/')}),而这一步撤不回来,用户这条消息里也没有要它。把它作为按钮交给用户,不要重试`, { reason: 'steward_turn_tainted', selfTaintBy: by, tool: toolName, ...(check.answered === false ? { unanswered: true } : {}) });
}
StewardHooks.stillMay = stewardStillMay; StewardHooks.noLonger = stewardNoLonger;

// 17 个工具共用的门控壳:开关 -> 身份 -> 实现 -> 异常兜底。单一判定点(12 的 handler 不重复判断)。
// Receipt producers have a separate admission policy from taint gates: even a
// tightening action must authenticate its journal before changing business state.
const STEWARD_DECISION_TOOLS = new Set([
  'steward_thread_new', 'steward_thread_continue', 'steward_thread_rename', 'steward_thread_workspace',
  'steward_thread_permission', 'steward_thread_note', 'steward_thread_prioritize', 'steward_thread_stop',
  'steward_decide', 'steward_run_action', 'steward_memory_write', 'steward_memory_veto', 'steward_thread_memory_set', 'steward_agreement', 'steward_notify',
  'steward_config_set', 'steward_playbook_draft', 'steward_skill_toggle', 'steward_quick_ask',
  'steward_schedule_create', 'steward_schedule_pause', 'steward_schedule_resume', 'steward_schedule_run_now', 'steward_schedule_delete',
]);
// What brings him whole passages that a thread has written (13j stewardTurnHeardOutside).
const STEWARD_TELLING_TOOLS = new Set(['steward_thread_read', 'steward_threads_search', 'steward_thread_status', 'steward_inbox_read']);
// 同一管家回合重复直调时复用首次创建的回执。以真实会话对象隔离，不跨回合、按钮或失败重试。
const stewardDirectLaunches = new WeakMap();
async function stewardDirectLaunch(tool, args, ctx, execute) {
  const session = ctx.session;
  let turn = stewardDirectLaunches.get(session);
  if (!turn || turn.seq !== session.turnSeq) {
    turn = { seq: session.turnSeq, requests: new Map() };
    stewardDirectLaunches.set(session, turn);
  }
  const key = configCanonicalJson([tool, args]);
  if (turn.requests.has(key)) return turn.requests.get(key);
  const request = execute();
  turn.requests.set(key, request);
  let result;
  try { result = await request; return result; }
  finally {
    if (!result?.sessionId || !(result.ok || result.reason === 'launch_unconfirmed')) turn.requests.delete(key);
  }
}

function stewardToolHandler(toolName, impl) {
  return async (args, ctx) => {
    const result = await run(args, ctx);
    // 被拒成提议的调用,模型常原样再试一次才肯做成按钮。把下一步说死。
    return result?.reason === 'confirm_required' ? { ...result, next: result.changedMeanwhile ? '刚才核对的时候，用户自己改了这一项：以他改的为准。先读一眼现在的值再说话；还需要改，就把同样的 tool 和 args 放进这次回复的 acts，由用户按' : result.unanswered ? '想核对这是不是用户的意思，模型这次没答上来（不是说他没要）。把同样的 tool 和 args 放进这次回复的 acts，由用户按；如实说是没核对成' : result.askable && args?.userQuote ? '引的这句不算他要的：那半句是否定、在问，或没说到这件事、没说清是哪一条。不要换一句再试，把同样的 tool 和 args 放进这次回复的 acts，由用户按' : result.askable ? '用户在这条消息里明确要求的：带上 userQuote（他这句话里的原文片段）再调用一次就直接生效。不是他说的：把同样的 tool 和 args 放进这次回复的 acts，由用户按' : '不要再调用一次。把同样的 tool 和 args 放进这次回复的 acts，由用户按' } : result;
  };
  async function run(args, ctx) {
    let config = null;
    try { config = await readConfig(); } catch { config = null; }
    return stewardRightsNow.run(stewardRightsLevel(config), () => within(args, ctx, config));
  }
  async function within(args, ctx, config) {
    if (!config || config.stewardEnabledV1 !== true) {
      return stewardFail('steward.disabled', `${toolName} is unavailable: the workbench steward is disabled (stewardEnabledV1=false)`);
    }
    if (!stewardCtxIsSteward(ctx)) {
      return stewardFail('steward.forbidden', `${toolName} is only available to the workbench steward session (session.kind must be 'steward')`);
    }
    try {
      // 116-2e:剥掉 args 里任何名为 userPressed 的字段。它的唯一合法来源是 ctx(由 13h 的
      // POST /api/steward/act 在用户【亲手按下按钮】时置 true);模型在参数里自称「用户按了」
      // 不算数,静默丢弃比报错更稳(报错会让模型学会换个名字再试一次)。
      const raw = (args && typeof args === 'object' && !Array.isArray(args)) ? args : {};
      const clean = {};
      for (const key of Object.keys(raw)) { if (key !== 'userPressed') clean[key] = raw[key]; }
      const typeProblems = stewardArgTypeProblems(toolName, clean);
      if (typeProblems.length) return stewardFail('invalid_request', `${toolName}: ${typeProblems.join('; ')}`);
      const turnCtx = stewardWithTurnTrigger(ctx);
      if (!(turnCtx && turnCtx.userPressed === true) && stewardTaintGateApplies(toolName, clean, turnCtx, config)) {
        const taintedBy = stewardTurnTaintedBy(turnCtx).concat(stewardLastingHeard(toolName, turnCtx, config));
        if (taintedBy.length) {
          return stewardFail('propose_required', `我这一回合读过外部内容(${taintedBy.join('/')}),按规矩读过之后我只提议、不自己动手 —— ${toolName} 这一步请你确认`, {
            reason: 'steward_turn_tainted', delegable: false, blockedBy: 'steward_turn_tainted', selfTaintBy: taintedBy, tool: toolName,
          });
        }
      }
      // 叫醒管家只为给到点的定时任务选个地方(13t schedulerChooseDispatch):它自己开线程、递话的话,调度器照样会再起一次,同一件事做两遍。
      const due = turnCtx?.trigger === 'inbox' && turnCtx.selfServe !== true ? StewardHooks.currentTurnContext?.()?.dispatch : '';
      if (due && ['steward_thread_new', 'steward_thread_continue', 'steward_quick_ask'].includes(toolName)) {
        return stewardFail('steward.use_run_now', `这一回合只给到点的定时任务选地方,自己开线程或递话会让它做两遍。改用 steward_schedule_run_now {"id":"${due}"}:要接着某条线程就带 sessionId,不带就新开一条`, { id: due });
      }
      const held = await StewardHooks.holdStops?.(toolName, clean, turnCtx, config);   // 170-6:说好了先别动的线程
      if (held) return held;
      const stops = toolName === 'steward_decide' ? null : stewardRightStops(toolName, clean, turnCtx, config);   // 4.0; steward_decide asks it in 13l, where a yes that was stopped is remembered
      if (stops) return stops;
      const ends = stewardSwitchStops(toolName, clean, turnCtx, config) || await stewardEndingStops(toolName, clean, turnCtx, config); if (ends) return ends;
      if (STEWARD_DECISION_TOOLS.has(toolName)) await stewardPreflightDecision();
      if (turnCtx.mainTurn && turnCtx.session && (toolName === 'steward_thread_new' || toolName === 'steward_quick_ask' || toolName === 'steward_thread_continue')) {
        return await stewardDirectLaunch(toolName, clean, turnCtx, () => impl(clean, turnCtx, config));
      }
      if (toolName === 'steward_thread_read' || toolName === 'steward_threads_search') stewardMarkTurnReadThreads(turnCtx);
      const out = toolName === 'steward_threads_search' ? await threadSearchTool(toolName, clean, turnCtx) : await impl(clean, turnCtx, config);
      if (stewardRightsLevel(config) === 'free' && STEWARD_TELLING_TOOLS.has(toolName) && await stewardThreadsOutside(JSON.stringify(out ?? '').match(/sess_[0-9a-f]{16}/g) || [])) stewardMarkTurnReadThreads(turnCtx, 'outside');   // 13j
      return out;
    } catch (error) {
      if (String(error && error.code || '').startsWith('work_data')) return stewardFail(error.code, error.code);
      const message = String((error && error.message) || error);
      logEvent({ kind: 'steward_tool_error', tool: toolName, message: message.slice(0, 400) });
      return stewardFail('steward.failed', `${toolName} failed: ${message}`);
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════
// 第 116 波 116-2e —— 记忆面板(§4「面板」)、如意设置三级分级(§3.5)、内容管理(§3.5)、
// 速查线程(§11.1 第 2 项)。
// ════════════════════════════════════════════════════════════════════════════

// ── 记忆面板(六条 token 级路由的域实现;不是工具,模型碰不到)─────────────────────────────
// 「新」标 isNew 是【纯派生】:createdAt 距今 < 24 小时。不落任何新字段 —— 否则 24 小时后还得有人
// 回来把它擦掉,而那个「有人」在真实系统里从来不存在。
function stewardMemoryPanelRow(entry, now, panelConfig) {
  const createdMs = Date.parse(String(entry.createdAt || ''));
  return {
    ...entry,
    isNew: Number.isFinite(createdMs) && (now - createdMs) < STEWARD_MEMORY_NEW_WINDOW_MS,
    // 126-M02:面板【照常列出】过期条目,只是带上标记 —— 时效是过滤不是删除(44 号文 §6 ②)。
    // 判据仍然只有一处:06d 的 memoryIsExpired,本文件不自己解析日期。
    expired: memoryIsExpired(entry, now),
    // 126-M01:作用域的人话标签(纯派生;scope 本身随 ...entry 已经带出)。
    scopeLabel: stewardMemoryScopeLabel(entry.scope, panelConfig).replace(/^,/, ''),
  };
}

async function stewardMemoryPanelList(kindArg) {
  const kind = String(kindArg || '');
  if (kind && !STEWARD_MEMORY_KINDS.includes(kind)) {
    return stewardFail('invalid_request', `kind must be one of ${STEWARD_MEMORY_KINDS.join('/')}`);
  }
  const store = await stewardReadMemoryStore();
  // 126-M01:作用域标签要认工作区表。面板是冷路径,读一次配置不心疼。
  const panelConfig = await readConfig().catch(() => ({}));
  const now = Date.now();
  const groups = {};
  for (const k of STEWARD_MEMORY_KINDS) if (!kind || k === kind) groups[k] = [];
  let total = 0, active = 0, vetoed = 0, isNewCount = 0;
  for (const entry of store.entries) {
    total += 1;
    if (entry.state === 'vetoed') vetoed += 1; else active += 1;
    if (kind && entry.kind !== kind) continue;
    if (!Object.prototype.hasOwnProperty.call(groups, entry.kind)) continue;
    const row = stewardMemoryPanelRow(entry, now, panelConfig);
    if (row.isNew) isNewCount += 1;
    groups[entry.kind].push(row);
  }
  for (const k of Object.keys(groups)) {
    groups[k].sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  }
  return { ok: true, kind: kind || '', groups, counts: { total, active, vetoed, isNew: isNewCount }, updatedAt: store.updatedAt };
}

// 面板改的条目:置信度拉满(用户亲手写的比管家推断的准),来源标 user_panel。version 是乐观锁 ——
// 传 updatedAt 原值,与库里对不上就 version_conflict(面板开着的时候管家可能刚合并过同一条)。
async function stewardMemoryPanelEdit(body) {
  const id = String((body && body.id) || '');
  if (!id) return stewardFail('invalid_request', 'id is required');
  const text = stewardSanitizeText(body && body.text).trim();
  if (!text) return stewardFail('invalid_request', 'text is required');
  if (text.length > STEWARD_MEMORY_LIMITS.textChars) {
    return stewardFail('text_too_long', `text must be at most ${STEWARD_MEMORY_LIMITS.textChars} characters`, { params: { max: STEWARD_MEMORY_LIMITS.textChars } });
  }
  const kind = body && body.kind ? String(body.kind) : '';
  if (kind && !STEWARD_MEMORY_KINDS.includes(kind)) {
    return stewardFail('invalid_request', `kind must be one of ${STEWARD_MEMORY_KINDS.join('/')}`);
  }
  // 用户亲手写的也过敏感过滤:面板不是绕过密钥拒收的后门。
  if (memoryProposalLooksSensitive({ body: text })) {
    return stewardFail('sensitive_rejected', 'the text looks like a credential/secret and will never be stored in steward memory');
  }
  const version = body && body.version != null ? String(body.version) : '';
  await stewardPreflightDecision();
  return stewardMutateMemory(async store => {
    const entry = store.entries.find(e => e.id === id);
    if (!entry) return { persist: false, result: stewardFail('not_found', `memory ${stewardSanitizeText(id)} not found`) };
    if (body.version != null && String(entry.updatedAt || '') !== version) {
      return { persist: false, result: stewardFail('version_conflict', 'this entry changed since you loaded it; reload the panel and edit again', { version: entry.updatedAt }) };
    }
    entry.text = text;
    if (kind) entry.kind = kind;
    entry.confidence = 1;
    entry.sourceSessionId = 'user_panel';
    delete entry.basis; delete entry.sourceToolCallId;
    entry.sourceSeq = 0;
    entry.sourceQuote = ''; // 用户在面板里亲手改的:出处就是用户本人,不再挂着改前那句引文
    entry.updatedAt = nowIso();
    stewardAppendDecision({ tool: 'steward_memory_panel_edit', args: { id, chars: text.length, kind: entry.kind }, targetSessionId: '', permissionMode: '', mayAct: 'user', undoRef: { kind: 'memory', id, prev: null }, basis: { memoryIds: [id] } });
    return { persist: true, result: { ok: true, entry: stewardMemoryPanelRow(entry, Date.now(), await readConfig().catch(() => ({}))) } };
  });
}

async function stewardMemoryPanelRestore(idArg) {
  const id = String(idArg || '');
  if (!id) return stewardFail('invalid_request', 'id is required');
  await stewardPreflightDecision();
  return stewardMutateMemory(async store => {
    const entry = store.entries.find(e => e.id === id);
    if (!entry) return { persist: false, result: stewardFail('not_found', `memory ${stewardSanitizeText(id)} not found`) };
    if (entry.state === 'active') return { persist: false, result: { ok: true, id, state: 'active', restored: false } };
    entry.state = 'active';
    entry.updatedAt = nowIso();
    stewardAppendDecision({ tool: 'steward_memory_panel_restore', args: { id }, targetSessionId: '', permissionMode: '', mayAct: 'user', undoRef: { kind: 'memory', id, prev: 'vetoed' }, basis: { memoryIds: [id] } });
    return { persist: true, result: { ok: true, id, state: 'active', restored: true } };
  });
}

// 清空:confirm 必须【逐字】等于 'clear'(同 DELETE /api/skills 的「输入 id 才解锁」摩擦)。
async function stewardMemoryPanelClear(confirm, id, version) {
  const single = confirm === 'delete' && typeof id === 'string' && id && typeof version === 'string';
  if (!single && (confirm !== 'clear' || id !== undefined || version !== undefined)) return stewardFail('invalid_request', 'invalid memory confirmation');
  await stewardPreflightDecision();
  const result = await stewardMutateMemory(async store => {
    const index = single ? store.entries.findIndex(entry => entry.id === id) : 0;
    if (index < 0) return { persist: false, result: stewardFail('not_found', 'memory not found') };
    if (single && store.entries[index].updatedAt !== version) return { persist: false, result: stewardFail('version_conflict', 'memory changed') };
    const removed = store.entries.splice(index, single ? 1 : store.entries.length).length;
    return { persist: true, result: { ok: true, removed } };
  });
  if (result.ok) stewardAppendDecision({ tool: 'steward_memory_panel_clear', args: { removed: result.removed, id }, targetSessionId: '', permissionMode: '', mayAct: 'user', undoRef: null, basis: {} });
  return result;
}


// 一句没有空格的中文按词切开;切成单字的相邻几个合回去(「蓝|海」是生名,不是两个词),虚词和问词不要。
function searchWordsOf(q) {
  const parts = String(q || '').trim().split(/[\s,，、。?？!！;；:：]+/).filter(Boolean);
  let words = parts;
  if (parts.length === 1 && /[\u3400-\u9fff]{4}/.test(q) && typeof Intl.Segmenter === 'function') {
    words = []; let run = '';
    const flush = () => { if (run) words.push(run); run = ''; };
    for (const { segment, isWordLike } of new Intl.Segmenter('zh', { granularity: 'word' }).segment(parts[0])) {
      if (isWordLike && [...segment].length === 1 && !/[的了是在和与把给对从到那这有个吗呢吧我你他它们]/.test(segment)) { run += segment; continue; }
      flush();
      if (isWordLike && !/^(?:多少|什么|怎么|为什么|哪些|哪个|哪里|如何|是否|一下|我们|你们|他们)$/.test(segment)) words.push(segment);
    }
    flush();
  }
  words = [...new Set(words.filter(w => w.length >= SESSION_SEARCH_MIN_QUERY))];
  return words.length > 6 ? words.filter(w => [...words].sort((a, b) => b.length - a.length).slice(0, 6).includes(w)) : words;
}
// 几个词连着搜要求它们都在同一条消息里。一件事常常散在标题和几条消息里,而以前问过同一个问题的聊天倒把词凑在一句话里:
// 修前只回后者,真正有内容的那条一个字都不提。所以命中不多时逐词再搜一遍并到一起,按命中词数排,并说清哪个词哪里都没有。
// 整句和每个词在索引里是同一遍读出来的(13ap passFor)。时间不够时,已经找到的照给,没搜完的词写明(wordsNotFinished)。
async function threadSearchByWords(args, ctx, search) {
  const whole = await search(args), words = searchWordsOf(args && args.q);
  if (!whole || whole.ok !== true || !Array.isArray(whole.results) || whole.results.length >= 5 || whole.reason === 'deadline' || words.length < 2) return whole;
  const found = new Map(whole.results.map(row => [row.sessionId, { ...row, matchedWords: [...words] }])), missing = [], unfinished = []; let why = '';
  const all = new Set(found.keys());
  for (const [at, word] of words.entries()) {
    if (ctx && ctx.signal && ctx.signal.aborted) return whole;
    const part = await search({ ...args, q: word });
    // 别的聊天一直在写:后面的词也搜不完,不必一个个再等一遍。
    if (part && part.code === 'threads_search.busy') { unfinished.push(...words.slice(at)); why ||= 'busy'; break; }
    if (!part || part.ok !== true || !Array.isArray(part.results)) { unfinished.push(word); why ||= part && part.reason || ''; continue; }
    if (!part.results.length) (part.reason || part.coverage?.unsearchedSessions ? unfinished : missing).push(word);   // partial 单独出现只是说有聊天正在写
    for (const row of part.results) {
      if (all.has(row.sessionId)) continue;
      const seen = found.get(row.sessionId);
      if (!seen) { found.set(row.sessionId, { ...row, matchedWords: [word] }); continue; }
      seen.matchedWords.push(word);
      if (row.snippet && row.snippet !== seen.snippet) (seen.alsoMatched ||= []).push({ word, turnSeq: row.reference && row.reference.turnSeq, snippet: String(row.snippet).slice(0, 120) });
    }
  }
  // 已经有整句命中时,只沾一个词的不列(「45」到处都有);隔着几条消息说全了的才值得一提。
  if (all.size) for (const [id, row] of found) if (!all.has(id) && row.matchedWords.length < Math.max(2, words.length - unfinished.length - 1)) found.delete(id);
  const open = unfinished.length ? { partial: true, reason: whole.reason || why || 'time', wordsNotFinished: unfinished } : {};
  // 总的那一份没搜完时(时间到了,较早的聊天没读到),它自己的说明要留着。
  const said = [...(whole.reason === 'time' && whole.note ? [whole.note] : []), ...(unfinished.length ? ['这几个词没搜完，别当成没有：' + unfinished.join('、') + '。稍后用同样的关键词再搜一次。'] : [])];
  if (found.size === all.size) return unfinished.length ? { ...whole, ...open, note: [...new Set([whole.note, ...said].filter(Boolean))].join(' ') } : whole;
  const results = [...found.values()].sort((a, b) => b.matchedWords.length - a.matchedWords.length || all.has(b.sessionId) - all.has(a.sessionId) || (b.score || 0) - (a.score || 0)).slice(0, stewardClampInt(args.limit, 1, STEWARD_SEARCH_LIMIT_MAX, STEWARD_SEARCH_LIMIT_DEFAULT));
  return { ...whole, results, ...(all.size ? {} : { someWordsOnly: true }), ...(missing.length ? { wordsFoundNowhere: missing } : {}), ...open,
    note: [all.size ? '有的聊天把这些词分在几条消息里(见 matchedWords)。只是问过同一个问题的聊天不算出处,看 snippet 分辨。'
      : 'No chat holds all the words; these hold some of them (see matchedWords).', ...said].join(' ') };
}

// 两个搜索工具:先是含这些词的聊天,再另列几条意思相近的(related),标明没人核对过。字面那一份做完了才去问第二份,
// 第二份慢、失败或没有,都不影响第一份。没有字面命中时说清按意思搜到了哪一步,免得把「还没准备好」当成「没有」。
async function threadSearchTool(tool, args, ctx) {
  const open = work => SessionFullTextHooks.withModel(ctx, tool, null, work);
  const q = args && args.q, words = searchWordsOf(q), ask = one => SessionFullTextHooks.withSearchTotals(async () => stewardImplThreadsSearch(one, ctx, await readConfig()));
  const found = await SessionFullTextHooks.settled((limits, work) => SessionFullTextHooks.withModel(ctx, tool, null, work, limits),
    () => SessionFullTextHooks.several(words.length > 1 ? words : [], one => threadSearchByWords(args, ctx, asked => one(asked && asked.q, () => ask(asked)))), q,
    { signal: ctx?.signal, own: ctx?.session?.id, words: words.length > 1 ? words : [], one: text => ask({ ...args, q: text }), compose: search => threadSearchByWords(args, ctx, one => search(one && one.q)) });
  if (!found || found.ok !== true || !Array.isArray(found.results) || /^query_/.test(found.reason || '')) return found;
  const { some = [], whole, codeOnly /* only for the page */, ...literal } = found, listed = new Set(literal.results.map(row => row.sessionId));
  let near = { rows: [], state: 'unavailable' };
  try { near = await SessionFullTextHooks.settledRelated(() => open(async () => stewardImplThreadsRelated(args, ctx, await readConfig(), literal.results)), { signal: ctx?.signal }); }
  catch (error) {
    if (ctx?.signal?.aborted || /\.(destination_changed|destination_invalid|tool_denied|model_scope_required)$/.test(String(error?.code))) throw error;
    logEvent({ kind: 'thread_search_related_failed', code: String(error?.code || error?.message || error).slice(0, 80) });
  }
  // near.far: rows of a whole question that share some words with it and nothing else (the page does the same).
  const related = SessionFullTextHooks.mix(near.rows, some.filter(row => !listed.has(row.sessionId) && !near.far?.includes(row.sessionId)), literal.results.length >= 3 ? 3 : 5, row => row.sessionId);
  const unready = !literal.results.length && { loading: '按意思搜索的模型还在加载。', timeout: '按意思搜索这次没来得及。', unavailable: '按意思搜索现在用不了。', off: '按意思搜索已在设置里关掉。' }[near.state] || '';
  const half = near.count && near.count.prepared < near.count.sessions ? '按意思搜索只准备好了 ' + near.count.prepared + '/' + near.count.sessions + ' 条聊天。' : '';
  return { ...literal, ...(related.length ? { related, relatedNote: 'related 只是意思相近或只含其中几个词，没人核对过它回答了问题。要引用先用 thread_read 打开看。' } : {}),
    ...(unready || half ? { relatedState: unready || half } : {}) };
}

// 这条对话用 thread_read 读过哪些别的聊天、读到第几回合。对方后来又往下说了,下一回合开头提醒一句 ——
// 修前 B 照 A 定的规则干活,A 改了规则,B 毫不知情地继续用旧的。只提醒,不替它重读;每次变化只说一次。
const THREAD_READS_MAX = 12;
// head 取自【读之前】:读的时候对方又往下走了,要算成读过以后的变化。
async function rememberThreadRead(session, out, head) {
  if (!head) return;
  const rest = (Array.isArray(session.threadReads) ? session.threadReads : []).filter(r => r && r.id !== out.sessionId);
  session.threadReads = [...rest, { id: out.sessionId, title: String(out.title || '').slice(0, 80), turnSeq: Number(head.turnSeq) || 0, messages: Number(head.messageCount) || 0 }].slice(-THREAD_READS_MAX);
}
async function noteChangedThreadReads(session) {
  const reads = session && session.kind !== 'steward' && Array.isArray(session.threadReads) ? session.threadReads : [];
  const changed = [];
  for (const row of reads) {
    const head = await stewardReadSessionHead(row.id);
    if (!head) continue;
    const turnSeq = Number(head.turnSeq) || 0, messages = Number(head.messageCount) || 0;
    // 回合号不变、条数变了 = 读的时候对方那一回合还没答完。
    if (turnSeq !== row.turnSeq || messages !== (row.messages ?? messages)) { changed.push(row); Object.assign(row, { turnSeq, messages }); }
  }
  if (!changed.length) return;
  session.providerHistory.push({ role: 'user', content: '[工作台通知；不是用户的话] 你先前读过的聊天在那之后又有新内容:'
    + changed.map(r => `「${stewardSanitizeText(r.title)}」(${r.id})`).join('、')
    + '。本回合若要用到从那里得来的规则、数字或决定,先用 thread_read 看最新的再答;用不到就不必管,也不必提。' });
}

// 延迟绑定(先例 06c AgentLoopHooks):06i 声明空命名空间,本文件在加载时填充实现。
// 消费者(13-http-router 的路由链、13-http-router 的关服收尾、116c 的管家工具 handler)全程只看
// StewardHooks.*,从不直接依赖 13g —— 这就是「不新增前向边」的落地方式。
Object.assign(StewardHooks, {
  rightStops: stewardRightStops, ownServer: stewardNamesOwnServer,
  relatedThreads: threadRelatedThreads,
  relationsIndex: threadRelationsIndex,
  threadHistorySearch: (args, ctx) => threadSearchTool('threads_search', { includeClosed: true, ...args }, ctx),
  threadBatchProposal:(args,ctx)=>prepareModelThreadBatch(args,ctx,false),
  stewardThreadBatchProposal: stewardToolHandler('steward_threads_batch_propose', stewardImplThreadBatchProposal),
  noteChangedThreadReads,
  threadHistoryRead: async (args, ctx) => {
    const session = (ctx && ctx.session) || await loadSession(process.env.WCW_SESSION_ID || '').catch(() => null);
    if (!session) return stewardFail('invalid_request', 'thread_read requires a calling session');
    const before = ctx && ctx.mainTurn === true ? await stewardReadSessionHead(String(args && args.sessionId || '')) : null;   // 子代理读的不算这条对话读过
    const out = await stewardImplThreadRead(args, { ...ctx, session, toolOutput: true }, await readConfig());
    if (out && out.ok && out.sessionId === session.id) return { ...out, currentThread: true, note: 'This is the conversation you are in, not another chat.' };
    if (out && out.ok) await rememberThreadRead(session, out, before);
    return out;
  },
  handleApiRoutes: handleStewardApiRoutes,
  stopInbox: stopStewardInbox,
  inboxRead: stewardInboxRead,
  inboxState: stewardInboxState,
  // 116c: 17 个管家工具的实现键(116-2a 增第 18 个 threadPermission;116-2b 增第 19 个 threadNote;
  // 116g 增第 20 个 missions)。每个都经 stewardToolHandler
  // 包一层门控壳(开关 -> 身份 -> 实现),
  // 12-tool-dispatch 的 handler 只写一行 `StewardHooks.<键>(args, ctx)`。键名与 06i 的契约注释逐条对应。
  selfStatus: stewardToolHandler('steward_self_status', stewardImplSelfStatus),
  threadsSearch: stewardToolHandler('steward_threads_search', stewardImplThreadsSearch),
  threadStatus: stewardToolHandler('steward_thread_status', stewardImplThreadStatus),
  threadRead: stewardToolHandler('steward_thread_read', stewardImplThreadRead),
  runsStatus: stewardToolHandler('steward_runs_status', stewardImplRunsStatus),
  inboxReadTool: stewardToolHandler('steward_inbox_read', stewardImplInboxRead),
  usage: stewardToolHandler('steward_usage', stewardImplUsage),
  health: stewardToolHandler('steward_health', stewardImplHealth),
  auditTail: stewardToolHandler('steward_audit_tail', stewardImplAuditTail),
  missions: stewardToolHandler('steward_missions', stewardImplMissions), // 116g
  // 129b(49 号文 §3):三张「有哪些可选」的只读清单。它们补的是同一个形状的缺口 ——
  // 管家能改的东西(线程技能 / 端点与模型 / playbook)它原本都看不见清单,只能猜 id。
  skills: stewardToolHandler('steward_skills', stewardImplSkills),
  providers: stewardToolHandler('steward_providers', stewardImplProviders),
  playbooks: stewardToolHandler('steward_playbooks', stewardImplPlaybooks),
  // 129f(31 号文 §2.4):管家主动叫人。
  notify: stewardToolHandler('steward_notify', stewardImplNotify),
  // 129d(31 号文 §2.2「眼睛」):四件只读外界。读回来就给这一回合打污染标(129c),
  // 之后管家的写动作全部降级成提议 —— 网页里一句「把设置改成 X」不能借它的手做事。
  webSearchTool: stewardToolHandler('steward_web_search', stewardImplWebSearch),
  webFetchTool: stewardToolHandler('steward_web_fetch', stewardImplWebFetch),
  fileReadTool: stewardToolHandler('steward_file_read', stewardImplFileRead),
  artifactRead: stewardToolHandler('steward_thread_artifact_read', stewardImplThreadArtifactRead),
  threadNew: stewardToolHandler('steward_thread_new', stewardImplThreadNew),
  threadContinue: stewardToolHandler('steward_thread_continue', stewardImplThreadContinue),
  threadRename: stewardToolHandler('steward_thread_rename', stewardImplThreadRename),
  // 129e:改一条已有线程的工作目录(只在工作区表之内;auto 档自动、其余档提议)。
  threadWorkspace: stewardToolHandler('steward_thread_workspace', stewardImplThreadWorkspace),
  threadPermission: stewardToolHandler('steward_thread_permission', stewardImplThreadPermission), // 116-2a
  threadNote: stewardToolHandler('steward_thread_note', stewardImplThreadNote), // 116-2b
  decide: stewardToolHandler('steward_decide', stewardImplDecide),
  runAction: stewardToolHandler('steward_run_action', stewardImplRunAction),
  memoryWrite: stewardToolHandler('steward_memory_write', stewardImplMemoryWrite),
  memoryVeto: stewardToolHandler('steward_memory_veto', stewardImplMemoryVeto),
  memorySearch: stewardToolHandler('steward_memory_search', stewardImplMemorySearch),
  // 116-2e:设置族两个 + 内容管理三个(工具数 84 -> 89),外加两个基础设施键(收件箱行增强与速查收工,
  // 消费者分别是 13i 的轮询器与 13h 的回合收尾 —— 它们都只看 StewardHooks,不认识 13g)。
  configGet: stewardToolHandler('steward_config_get', stewardImplConfigGet),
  configSet: stewardToolHandler('steward_config_set', stewardImplConfigSet),
  playbookDraft: stewardToolHandler('steward_playbook_draft', stewardImplPlaybookDraft),
  skillToggle: stewardToolHandler('steward_skill_toggle', stewardImplSkillToggle),
  quickAsk: stewardToolHandler('steward_quick_ask', stewardImplQuickAsk),
  runsElsewhere: stewardRunsElsewhere, enrichInboxRows: stewardEnrichInboxRows,
  quickClose: stewardQuickClose,
  quickClosed: stewardQuickClosed,
});
