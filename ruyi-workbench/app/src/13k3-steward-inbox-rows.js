// ── 管家收件箱的行:给每一行补上它说的是什么,速查线程看完即收工 ─────────────────────────────────────────
// 自 13k(线程族工具)搬来:调它的是收件箱(13i 每轮落盘前)和运行器(13q 回合之后),不是哪一件线程工具。
// 只经 StewardHooks.enrichInboxRows / quickClose 被调,由本文件自己登记。
//
// 117s-H1(27 号文 §11.13.3,用户第三轮回话「线程的交付管家能不能看全」):给【每一条】管家关心的
// 线程的 `done` 行补上这一回合真正的交付 —— `payload.deliverable = {text,chars,truncated,turnSeq,files}`。
// 修前只有速查线程补一个 `answer`,而那个字段 13h 里【零渲染点】(grep 可自证):交付正文从来没有
// 进过收件箱回合,管家只拿到一行「线程第 N 回合跑完了」,正文全靠它自己再花一次 thread_read 配额去读。
// 判据用 06i 的 stewardWatchedThread —— 与 13i 决定「这条线程要不要入箱」的是同一条线,不另立第二套
// (用户自己在经典壳里聊的普通会话本来就不入箱,这里也就不会为它们装载会话)。
//
// 为什么不在 13i:13i 只认三条 seq 日志,不读会话正文;交付正文与本回合的文件账都要装载会话。经 StewardHooks 回调,
// 13i 就不需要认识管家工具族的任何符号(前向边红线)。
// 旁路纪律:抛错绝不反噬轮询器 —— 13i 那边整段包在 try 里,补不上就是少几个字段。
async function stewardEnrichInboxRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const heads = new Map();
  const pendingBySession = new Map();
  for (const row of list) {
    // 127 波 2-quater B1 ③:豁免命中的权限待决行补 exempt。只读待决旁路账(同一批同一线程只读一次),
    // 不装载会话;待决已经不是 pending(刚被答掉)就不挂 —— 摘录只描述「此刻还在等的那一条」。
    if (row && row.kind === 'needs_you' && row.payload && row.payload.interventionType === 'permission' && row.payload.interventionId) {
      const pendingSid = safeSessionId(row.sessionId);
      if (!pendingSid) continue;
      if (!pendingBySession.has(pendingSid)) pendingBySession.set(pendingSid, await readInterventions(pendingSid).catch(() => []));
      const iv = (pendingBySession.get(pendingSid) || []).find(item => item && String(item.id) === String(row.payload.interventionId));
      const exempt = stewardExemptPendingSummary(iv);
      const asks = !exempt && stewardRightsLevel(await readConfig().catch(() => null)) === 'free' ? stewardPendingExecutionSummary(iv) : null;   // 4.0: he decides this one too, so he has to see it
      if (exempt || asks) row.payload = { ...row.payload, ...(exempt ? { exempt } : { asks }) };
      continue;
    }
    if (!row || row.kind !== 'done' || row.payload?.source === 'launch_refused') continue;
    const sid = safeSessionId(row.sessionId);
    if (!sid) continue;
    if (!heads.has(sid)) heads.set(sid, await stewardReadSessionHead(sid).catch(() => null));
    const head = heads.get(sid);
    if (!head) continue;
    if (!stewardWatchedThread(head, sid, row.missionId)) continue;
    const quick = stewardRawKind(head) === STEWARD_QUICK_KIND && !!head.stewardQuick;
    const session = await loadSession(sid).catch(() => null);
    if (!session) continue;
    const payload = (row.payload && typeof row.payload === 'object') ? row.payload : {};
    // 回合号取事件自己的(第四源 stewardNormalizeSessionTurn 落的 payload.turnSeq);取不到就退到
    // 会话头上的当前回合号,再取不到才让下面的挑选退到「最后一条助手话」。
    const turnSeq = Math.max(0, Number(payload.turnSeq) || 0) || Math.max(0, Number(head.turnSeq) || 0);
    const deliverySession = turnSeq > 0 ? { messages: (session.messages || []).filter(message => Number(message.turnSeq) === turnSeq) } : session;
    const full = stewardSanitizeBlock(stewardTurnAssistantText(deliverySession, turnSeq));
    const patch = {};
    if (full.trim()) {
      patch.deliverable = {
        text: full.slice(0, STEWARD_DELIVERABLE_CHARS),
        chars: full.length,
        truncated: full.length > STEWARD_DELIVERABLE_CHARS,
        turnSeq,
        files: turnSeq > 0 ? stewardProducedFiles(session, turnSeq).map(file => stewardSanitizeText(file)) : [],
      };
    }
    // 速查线程的 `answer` 留着(老消费者与 116-2e 的收工判据都认它),但它现在与交付【同一份原文】,
    // 速查摘要与交付引用同一回合。
    if (quick) {
      patch.quick = true;
      patch.answer = stewardSanitizeText(full || (turnSeq > 0 ? '' : stewardLastAssistantText(session))).slice(0, STEWARD_QUICK_ANSWER_CHARS);
    }
    if (turnSeq > 0 && stewardTurnOnlyLooked(deliverySession)) patch.onlyLooked = true;
    if (Object.keys(patch).length) row.payload = { ...payload, ...patch };
  }
  return list;
}
// 170-8:这一回合里线程只看过东西(13p stewardIsRound 用)。写过文件、跑过命令、发出去过什么、用过连接器、派过助手都不算只看;认不出来的工具(10c useOf 按三种引擎的叫法认)和一条回答都没有的也不算。
function stewardTurnOnlyLooked(turn) {
  const answers = (turn.messages || []).filter(m => m && m.role === 'assistant');
  return answers.length > 0 && answers.every(m => !m.nativeAgents?.length && !turnEffectsApplied(m.turnSummary, m.toolCalls, call => ActivityHooks.useOf(call) === 'look' ? 'read' : 'exec'));
}

// 收工:回合结束后由 13h 调 —— 把 stewardQuick.closedAt 落在会话头上。收工后这条线程从管家的总览
// 与 steward_threads_search 里消失(经典壳照常看得见,它只是数据)。幂等:已收工的再调是无操作。
async function stewardQuickClose(sessionId) {
  const sid = safeSessionId(sessionId);
  if (!sid) return { ok: false, error: 'invalid_request' };
  const head = await stewardReadSessionHead(sid);
  if (!head || stewardRawKind(head) !== STEWARD_QUICK_KIND || !head.stewardQuick) return { ok: false, error: 'not_found' };
  // 116-3 P1-6:判「还算不算收工」走 stewardQuickClosed(它会把「收工后用户又聊了」算成重开),
  // 而不是只看 closedAt 是不是真值 —— 否则一条被用户重新用起来的速查线程再次收工时会被当成幂等
  // 直接返回,closedTurnSeq 永远停在第一次收工那一刻,它就再也关不上了。
  if (stewardQuickClosed(head)) return { ok: true, sessionId: sid, closedAt: head.stewardQuick.closedAt, changed: false };
  const closedAt = nowIso();
  // 收工时记下【当时的回合数】。之后会话每多一个用户回合,turnSeq 就会超过它 = 用户在继续用这条线程。
  const closedTurnSeq = Math.max(0, Number(head.turnSeq) || 0);
  await updateSessionMeta(sid, { stewardQuick: { ...head.stewardQuick, closedAt, closedTurnSeq } });
  return { ok: true, sessionId: sid, closedAt, closedTurnSeq, changed: true };
}

// No turn number was consumed. Keep the previous outcome intact and give this
// receipt its own identity, without asking the runner to start an inbox turn.
async function stewardQueuedRefusal(sessionId, reason) {
  const config = await readConfig();
  if (!config.stewardEnabledV1) return;
  const key = reason === 'target_stopped' ? 'stewardInbox.startStopped' : reason === 'changed_meanwhile' ? 'stewardInbox.startChanged' : 'stewardInbox.startRefused';
  const summary = doctorLocaleCatalog(config.locale)[key] || 'Queued turn did not start. Do not retry.';
  await stewardLoadState();
  const inboxSeq = ++stewardRuntime.inboxSeq;
  const row = { inboxSeq, kind: 'done', sessionId, missionId: sessionId, runId: '', seq: 'refused-' + inboxSeq, at: nowIso(), count: 1,
    payload: { source: 'launch_refused', aborted: true, wake: false, summary } };
  try { await stewardAppendInboxRows([row]); }
  catch (error) { if (stewardRuntime.inboxSeq === inboxSeq) stewardRuntime.inboxSeq--; throw error; }
  stewardRuntime.lastInboxAt = row.at;
  stewardHoldRefusal(row);
}

Object.assign(StewardHooks, { queuedRefusal: stewardQueuedRefusal, enrichInboxRows: stewardEnrichInboxRows, quickClose: stewardQuickClose });
