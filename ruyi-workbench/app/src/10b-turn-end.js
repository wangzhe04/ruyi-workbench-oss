// The end of a turn. The provider engine (09) and Claude Code (05) hand over what they know as plain data.
// Everything that has to happen once when a turn is over happens here, in one order: the files that changed, the summary with
// its works and the delivery evidence, the message, the title, what the page changed meanwhile, the result of the task, the
// last save, and then the notices. An engine keeps no copy of a step. dev-harness/unit/turn-end.test.js runs the same turn
// through all three and pins what is left behind.
// The record of the outcome in the session head and the look for something worth remembering are here as well, for 10 runSessionTurn.
// Nobody calls this file by name: it binds what it offers to SessionExecutionHooks, and so stays outside the ring of modules.
const TurnEnd = (() => {
  // The answer and its question can now belong to different turns. Complete the original card and journal entry together.
  async function finishNativeAnswers(session, onEvent) {
    for (const row of session.messages) {
      const id = row?.nativeQuestionId;
      if (!id || row.unheard || (row.heardIn || row.turnSeq) !== session.turnSeq) continue;
      const summary = String(row.content || '').replace(/\s+/g, ' ').trim().slice(0, 500);
      if (row.heardIn) {
        const prior = session.messages.find(m => m?.role === 'assistant' && m.turnSeq === row.turnSeq);
        const card = prior?.segments?.find(s => s.type === 'question' && s.questionId === id);
        if (card) Object.assign(card, { status: 'answered', answerSummary: summary });
      } else onEvent({ type: 'question_answer', questionId: id, ok: true, summary });
      await confirmNativeAnswer(session.id, id);
    }
  }
  // Who answered, as the hooks and the log want it. `who` is what also stands on the message, for the badge.
  const idsOf = turn => ({ traceId: turn.traceId, sessionId: turn.session.id, turnSeq: turn.session.turnSeq, engine: turn.who.engine });
  async function tellHooks(turn, { ok, stopped, errorClass, error, exitCode, replyLength, toolCalls, usage }) {
    const about = { ...idsOf(turn), providerId: turn.who.providerId, model: turn.who.model || 'default' };
    if (errorClass || !ok && !stopped) await AgentLoopHooks.dispatchAgentLoopHooks('onError', { ...about, aborted: stopped, exitCode, errorClass, error });
    await AgentLoopHooks.dispatchAgentLoopHooks('onTurnEnd', { ...about, ok, aborted: stopped, exitCode, errorClass, durationMs: Date.now() - turn.startedAt, replyLength, toolCalls, usage });
  }

  // The page and the programs of a command-line engine write to disk while the turn runs, and this copy of the conversation is
  // older. What they changed is read again before the last save, or that save would take it back. Not the task and its steps: the running
  // turn hears of every change of those at once (02 progressWritten), and the save puts them together by their own rule (02i).
  async function readChanges(session) {
    try {
      const disk = await whileSessionHeld(async () => { const found = await loadSession(session.id); if (!found) await refuseHeldSession(session.id); return found; });
      if (!disk) return;
      takeChoices(session, disk);
    } catch { /* keep what is in memory */ }
  }
  // Taken once more within the last save, which can have waited for a held file.
  function takeChoices(session, disk) {
    if (Array.isArray(disk.skills)) session.skills = disk.skills;   // what it is given to remember: every save keeps that by itself (02 saveSession)
  }

  // A turn that failed or went silent says so in its own message too, or whoever reads only the text would take it for finished.
  // The page shows it on the card instead.
  function failureNote({ who, idleMs, ok, stopped, error, reasonInText }) {
    const label = who.providerLabel || who.agentCliLabel;
    if (idleMs) return `[${label} 空闲超时] 本回合超过 ${Math.round(idleMs / 1000)} 秒没有任何进展(没有流式输出、工具心跳或子代理事件),已自动中止;可以重新发送。时长可在「设置 → 工作流与时限 → 一个回合多久没动静算卡住」调大`;
    return !ok && !stopped && error ? `[${label} 请求失败] ${reasonInText ? '程序没有正常结束,它说的原因就在上面' : error}` : '';
  }

  // session, message, executionOwner, onEvent, segments, workingDir, baseline, startedAt, traceId: the turn as it was started.
  // onEvent: to the page and into `segments`. There is no other way into either: both are made of the same series of events.
  // who: { engine, model, … } as it stands on the message; source: where the message came from; writer: name of the save in the log.
  // text, thinking, toolCalls, usage, nativeAgents, stderr: what the engine said and did. summaryText: when not all of text
  // (failureSaysAll: the failure instead). unheard: the text is what the program printed and not an answer it streamed. reasonInText: error stands in text already. ok, stopped, errorClass, error, exitCode: how it went. idleMs: the turn was ended
  // because nothing had come for so long, which is a failure and nobody's wish to stop. ledger: rows for the usage book. log: more fields and rows for the log.
  // nothingSent: the model was never asked (09 endUnprepared), so a repetition does nothing twice. If it could not be saved, the class says that
  // too: the words added meanwhile are gone from the queue and stand only on the screen.
  // ownHistory (provider history kept here), heard (words of an earlier turn that the model has read now, 05b-cli-turn-prep unheardWords), recovered (the summary that replaced a lost native history was used),
  // incomplete: { reason, tierOf } and failure: more for the result of a provider turn.
  // The safety check of the model declined the question, and the turn did nothing. In what the model is given next it would have every
  // later message declined, too. The person still sees it in the conversation.
  function leaveOutDeclined(history, declined) {
    const at = history.indexOf(declined);
    if (at >= 0) history[at] = { role: 'user', content: '[A message of the user stood here. The safety check of the model declined it, so it is left out.]' };
    return at >= 0;
  }
  async function finish(turn) {
    if (turn.executionOwner) turn.executionOwner.ending = true;   // whoever wants it stopped only has to wait now (02 settleTurnForMission)
    const { session, onEvent, who, toolCalls, stopped, error, exitCode, usage } = turn, ok = turn.ok && !stopped, endedAt = Date.now();
    const note = failureNote(turn), gap = turn.text && note ? '\n\n' : '', text = turn.text + gap + note, errorClass = turn.errorClass || (turn.idleMs ? 'idle_timeout' : undefined);
    if (turn.unheard && turn.text) onEvent({ type: 'assistant_delta', text: turn.text });
    // Claude Code may give the reason as its answer. The message does not say it twice, the card does.
    if (note) onEvent({ type: 'turn_failed', error: failureNote({ ...turn, reasonInText: false }), errorClass, ...(turn.failure || {}) });
    const folder = await reconcileWorkspaceTurnBaseline(turn.baseline, session.id, session.turnSeq, turn.workingDir, toolCalls).catch(() => null);
    const works = await RuyiHyperLink.takeResults(session, { hurry: stopped && !turn.idleMs });
    const summary = buildTurnSummary(session.turnSeq, toolCalls, who.engine, await turnJournalEntries(session.id, session.turnSeq), turn.workingDir, works.links, turn.executionOwner?.helperDesktop);
    noteOthersInFolder(summary, folder, turn.workingDir);
    // Claude Code writes by itself: other threads in the folder hear of it now, as far as it is known to be the work of this turn (03aa).
    if (who.engine === 'claude') ThreadWorkspace.noteFiles?.(session.id, await Promise.all(summary.filesChanged.filter(row => Number.isFinite(row.entrySeq) && !row.unsure && !row.unclear).map(async row => ({ file: await realpathForContainment(row.path), op: row.op }))).catch(() => []));
    const news = works.news(summary.works), byKey = stopped && turn.executionOwner?.stopReason === 'stop_key' ? { stoppedBy: 'key' } : {};   // 13by: the thread says which stop it was
    if (news.length) summary.news = news;
    if (typeof DeliveryHooks.capture === 'function') await DeliveryHooks.capture(session, summary, { startedAt: turn.startedAt, finalText: text }).catch(() => {});
    if (turn.recovered && ok) { delete session.agentRecoverySummary; delete session.agentRecoverySource; }
    wordsWereRead(turn.heard || [], session.turnSeq);
    await finishNativeAnswers(session, onEvent);
    // Nothing of an ended turn may be stored as still running.
    turn.segments.finalizeAll(stopped ? '回合被停止,进行中的工具已中断' : '回合结束,进行中的工具未完成', endedAt);
    const answer = {   // spent: how long it took, for the page
      role: 'assistant', content: text, turnSeq: session.turnSeq, thinking: turn.thinking || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined, segments: turn.segments.snapshot(), nativeAgents: turn.nativeAgents?.length ? turn.nativeAgents : undefined,
      turnSummary: summary, usage: usage || undefined, spent: { durationMs: Date.now() - turn.startedAt }, traceId: turn.traceId, createdAt: nowIso(), source: stopped ? 'aborted' : turn.source, ...byKey, ...who, exitCode,
    };
    session.messages.push(answer);
    if (turn.stderr) session.messages.push({ role: 'system', content: redact(turn.stderr), createdAt: nowIso(), source: 'stderr' });
    if (turn.declined && !ok && !toolCalls.length && leaveOutDeclined(session.providerHistory, turn.declined)) answer.questionOmitted = true;
    if (turn.ownHistory) session.providerHistoryCursor = session.messages.length;
    if (isUntitledSessionTitle(session.title)) session.title = sessionAutoTitle(turn.message) || 'Session';
    session.summary = sessionAutoSummary(turn.failureSaysAll && note || turn.summaryText || text) || session.summary || '';
    await readChanges(session);
    // A task that this turn completed gets its result here: after the message, which the result quotes, and after what others changed
    // in it was read, a stop above all.
    const how = session.__missionFinalizeHow;
    if (how) {
      delete session.__missionFinalizeHow;
      try { if (await finalizeMissionAfterTurn(session, how)) { onEvent({ type: 'mission', mission: session.mission }); answer.segments = turn.segments.snapshot(); } } catch { /* the turn ends all the same */ }
    }
    // A newer turn may own the conversation by now. Then nothing is saved over it and this turn is not announced as its last.
    let unsaved = null, end = { ok, errorClass, error };
    const superseded = !(await saveTurnFinalSession(session, turn.writer, { executionOwner: turn.executionOwner, takeFromHead: head => takeChoices(session, head) }).catch(failure => { unsaved = failure; return true; })), overtaken = superseded ? { superseded } : {};
    // The answer could not be written down. What the turn did has happened all the same: the class says so, and so neither the
    // scheduler nor the steward does it again by itself (06j schedulerMayHaveExecuted).
    if (unsaved && turn.nothingSent) end = { ok: false, errorClass: 'launch_error:not_saved', error };
    else if (unsaved) end = { ok: false, errorClass: SCHEDULER_MAY_HAVE_EXECUTED + 'answer_not_saved', error: `回答没能存进对话:对话文件写不进去(${String(unsaved.code || unsaved.name || 'error')}),可能一直被别的程序开着,也可能是磁盘满了` };
    const kept = !superseded && !unsaved;
    if (kept) works.told(summary.works);
    if (kept) RUYI_EVENTS.emit('thread.done', { sessionId: session.id, summary: String(session.summary || '').slice(0, 160) });
    // The tokens are spent either way.
    for (const row of turn.ledger || []) appendUsageLedger(row);
    onEvent({ type: 'turn_summary', ...summary });
    onEvent({ type: 'process', state: stopped ? 'stopped' : 'idle', ...(turn.idleMs ? { gaveUp: true } : {}), ...byKey });
    if (session.mission && kept) await bumpMissionChangeSeq(session.id, {
      type: errorClass || !ok && !stopped ? 'failure' : 'progress', cursor: { turnSeq: session.turnSeq, engine: who.engine },
      detail: { ok, aborted: stopped, errorClass: errorClass || '', filesChanged: summary.filesChanged.length, artifacts: summary.artifacts.length, commands: Number(summary.commands) || 0 },
    });
    await tellHooks(turn, { ...end, stopped, exitCode, replyLength: text.length, toolCalls: toolCalls.length, usage: turn.usageOf });
    logEvent({ kind: 'turn_end', ...idsOf(turn), provider: who.providerId, ...turn.log, ok: end.ok, exitCode, replyLen: text.length, tools: toolCalls.length, aborted: stopped, errorClass: end.errorClass, durationMs: Date.now() - turn.startedAt, ...overtaken });
    for (const row of turn.logRows || []) logEvent({ ...row, durationMs: Date.now() - turn.startedAt });
    ActivityHooks.turnDid(turn, summary, { ...end, unsaved: !!unsaved });
    ServiceStateHooks.turnEnded?.(turn, { ok, errorClass, error });
    // No complete answer, but the turn ran through: the scheduler has to know whether something was already done (13s).
    const { reason = '', tierOf } = ok && kept && turn.incomplete || {};
    onEvent({ type: 'result', ok: end.ok, exitCode, aborted: stopped, error: end.error, errorClass: end.errorClass,
      ...(kept && answer.questionOmitted ? { questionOmitted: true } : {}),
      ...(reason ? { incompleteReason: reason, ...(turnEffectsApplied(summary, toolCalls, tierOf) ? { effectsApplied: true } : {}) } : {}), ...(turn.failure || {}), ...overtaken });
  }

  // A turn that could not even start: no program, no address or no model. It says so in the conversation. It has done nothing,
  // so there is nothing to sum up, and what the thread was still to be told waits for the next turn.
  async function refuse(turn) {
    const { session, onEvent, text, errorClass, error } = turn, segments = createTurnSegmentBuilder();
    if (turn.executionOwner) Object.assign(turn.executionOwner, { did: { how: 'none' }, ending: true });
    // The reason stands beside the sentence, so that a reload draws the card with the way to the settings as well. Which provider it
    // was stands there too: the person may use another one by the time the card is clicked.
    const said = [{ type: 'assistant_delta', text }, { type: 'turn_failed', error, errorClass, providerId: turn.who.providerId, ...turn.result }];
    for (const event of said) segments.consume(event);
    session.messages.push({ role: 'assistant', content: text, segments: segments.snapshot(), traceId: turn.traceId, createdAt: nowIso(), source: 'fallback' });
    if (turn.ownHistory) session.providerHistoryCursor = session.messages.length;
    await saveSession(session, { executionOwner: turn.executionOwner });
    for (const event of said) onEvent(event);
    await tellHooks(turn, { ok: false, stopped: false, errorClass, error, toolCalls: 0 });
    ServiceStateHooks.turnEnded?.(turn, { ok: false, errorClass, error });
    onEvent({ type: 'result', ok: false, ...turn.result });
  }

  // ── What the thread remembers of its last turn: `stewardLastTurn` in the session head ──────────────────────────────────
  // 10 runSessionTurn calls this once at the end of each run, also when the engine never got to an end of its own. The inbox of
  // the steward and the state of a thread (06i) read it: without a record a turn counts as done, so every turn that failed
  // needs one, whoever started it and whether or not the steward watches the thread (F5). It only states a fact. Whether the
  // steward acts on it is decided in 13i.
  //
  // todosStartSig: the plan as it stood when the work on it began. Different at the end = this turn has worked on the plan, and
  // the steward may have it carried on (13p stewardUnfinishedFacts). A turn that the workbench woke goes on with the work of
  // the turn before it, so it takes over that value. With a fresh one it would say of a plan left at 0 of 3 that nobody has
  // touched it, and the thread would stand still.
  function planAtStart(session, woken) {
    const before = session.stewardLastTurn;
    return woken && before?.todosStartSig && Number(before.seq) === (Number(session.turnSeq) || 0) ? before.todosStartSig : sessionTodosSignature(session.todos);
  }
  function recordOf(run, seq) {
    const { session, body, source, result, error, stopped, todosStartSig } = run;
    if (source === 'scheduler') {
      const turn = { ok: !error, turnSeq: seq, result, stopped, error: error || undefined, desktopRefused: run.owner?.desktopRefused, stoppedByKey: run.owner?.stopReason === 'stop_key' };   // 13by
      return typeof body.schedulerOutcome === 'function' ? body.schedulerOutcome(turn)
        : { seq, ok: !error && result?.ok === true, aborted: result ? turnResultStopped(result) : stopped, errorClass: String(result?.errorClass || error || ''), at: nowIso(), todosStartSig };
    }
    if (!result && !error) return null;
    // 分步任务的协调回合不带指纹:步骤失败就停在那里等人看(有意保留的不同),不因为它顺手写过计划而自动往下做。
    const row = { seq, ok: result?.ok === true, aborted: turnResultStopped(result), errorClass: String(result?.errorClass || ''), at: nowIso(), todosStartSig: body.delegationPlan ? '' : todosStartSig };
    // 没被盯的线程只记【没成】的回合:成功回合的账缺席本来就读成 done(stewardCoveringLastTurn 只认 seq 覆盖到当前回合的那笔,
    // 旧的失败账不会被误读),而每个成功回合都多一次收尾后的会话头写盘,会让前端刚拿到的 ETag 立刻过期
    // (Windows CI session-get-etag 实测 304 变 200)。被盯的线程照旧每回合都记(todosStartSig 要用)。
    // 3.1 复审:有验收账本(session.mission)的线程也每回合都记。五态的 ledger_delivered 只认【盖得住当前回合、
    // 明说成功】的那笔账(有账本的线程不靠「缺席按成功」推断),不记的话:一条交办出去、正说「待验收」的线程,
    // 用户按了「别盯了」再自己回一句,回合跑成功了,旧账被新回合号盖过 —— 线程反而从「待验收」翻成红色「已停工」。
    // 管家派的回合(带 outcomeMeta)每回合都记:出身(launchedBy)和账同一次落盘,收件箱读到账时已经在头上。
    // 定时任务借用过的线程，下一次普通回合也要落账，替换上一轮的调度回执，避免后续接力读到旧结果。
    if (session.stewardLastTurn?.scheduler) return row;
    return row.ok && !body.outcomeMeta && !stewardWatchedThread(session, session.id, sessionMissionId(session) || session.id) && !(session.mission && typeof session.mission === 'object') ? null : row;
  }
  // First step, while the run still holds the thread: decide on the record and mark it as on its way (turnOutcomePending, read by
  // 04 and 13i), so that nobody reads "no record" in between. Second step, `write()`, when the thread is free again.
  function outcome(run) {
    const { session, owner, body, source, result, error, stopped, stillOwned } = run, id = session.id, seq = Number(session.turnSeq) || 0;
    // The engine is through. What it left on the list of running turns (it broke off with an error) goes now, before 10 tells the list
    // that the turn is over: it would go on to show the thread as running, take words for it, and nothing could wake it.
    if (activeChildren.get(id)?.executionOwner === owner) stopSession(id, 'broke_off');
    const over = () => { if (turnOutcomePending.get(id) === owner) turnOutcomePending.delete(id); };
    // One that a newer turn has overtaken leaves the record to that one. The steward's own conversation has none.
    const mine = stillOwned && !result?.superseded && seq > (Number(owner.turnSeqAtStart) || 0) && (source === 'scheduler' || id !== STEWARD_SESSION_ID);
    let row = null, broken = null;
    try {
      // No real turn was admitted (for example provider unavailable / queue
      // cancelled). Stop its dispatch timer without stamping an older turn.
      if (source === 'scheduler' && stillOwned && !mine && typeof body.schedulerOutcome === 'function') body.schedulerOutcome({ ok: !error, turnSeq: seq, result, stopped });
      if (mine) row = recordOf(run, seq);
    } catch (cause) { row = null; if (mine && source === 'scheduler') broken = cause; }
    // The person stopped it, not the program that was closed: written down, because a helper can end after a restart (10 runAgentWake).
    const held = row && (owner.cancelRequested || turnResultStopped(result)) && owner.stopReason !== 'shutdown' ? { wakeHeldAt: seq } : {};
    if (row || broken) {
      owner.outcomeSeq = Number(row?.seq ?? seq) || 0;
      turnOutcomePending.set(id, owner);
    }
    async function publishScheduled() {
      try {
        if (broken) throw broken;
        const receipt = sessionSchedulerTurnReceipt(row.scheduler);
        // Scheduled threads already carry launchedBy at creation. A reused user thread only lends this turn.
        const committed = await updateSessionMeta(id, { stewardLastTurn: row, ...held }, { waitForCommit: true,
          ...(receipt ? { expectedSchedulerOutcome: { ...receipt, state: ['pending', 'unknown'], seq: Number(row.seq) } } : {}),
        });
        if (!committed || !(Number(committed.stewardLastTurn?.seq) >= Number(row.seq))) throw new Error('Scheduler outcome was not committed');
        if (receipt && !sessionSchedulerTurnMatches(committed.stewardLastTurn, { ...receipt, seq: Number(row.seq) })) throw new Error('Scheduler outcome identity changed before commit');
        over();
      } catch (cause) {
        // The thread was deleted, before or during the write: there is no head left to write to, and nothing is uncertain.
        // The task keeps its own record (13s); held back here, it would stay "running" until the next start.
        if (sessionSaveIsTombstoned(session)) return over();
        // Keep this owner's pending fence and the scheduler's durable in-flight
        // occurrence. Recovery reports unknown; it must never replay the work.
        throw Object.assign(new Error('Scheduler outcome publication is uncertain'), { code: 'SCHEDULER_OUTCOME_UNCERTAIN', cause });
      }
      try { if (typeof StewardHooks.onThreadSettled === 'function') StewardHooks.onThreadSettled(); } catch { /* notification is a side channel */ }
    }
    async function write() {
      if (!row && !broken) return;
      if (source === 'scheduler') return publishScheduled();
      // 不 await:成败账是旁路,回合的收尾(brief 补写、返回值)不该排在一次会话头写盘后面。
      // 管家派的回合要等它落盘:13k 的派活登记与维护准入都覆盖到这笔账写完为止。
      const written = Promise.resolve()
        .then(() => updateSessionMeta(id, { ...(body.outcomeMeta || {}), stewardLastTurn: row, ...held }, source === 'steward' ? { waitForCommit: true } : {}))
        .catch(() => { /* 旁路:少一笔账只是退回「账缺席」,不反噬回合 */ })
        .finally(() => { over(); if (typeof StewardHooks.onThreadSettled === 'function') StewardHooks.onThreadSettled(); });
      if (source === 'steward') await written;
    }
    return { write };
  }

  // ── What is worth remembering beyond this thread ───────────────────────────────────────────────────────────────────────
  // The same for every thread, whether or not a page shows it. A card that the model itself asked for is announced. When the
  // user has spoken, 06d looks at their words, and only then asks the provider of this turn. Nothing is stored without the
  // user's click: the card waits on the server, and a page that shows the thread fetches it.
  const NOBODY_SPOKE = new Set(['agent_wake', 'scheduler', 'thread_relay']);
  function proposeMemory({ session, source, result, stillOwned }) {
    if (!stillOwned || session.kind === 'steward' || result?.ok !== true || result.aborted || result.errorClass || result.superseded) return;
    void proposeMemoryFromSession(session.id, { judge: !NOBODY_SPOKE.has(source) })
      .then(card => { if (card.proposal && card.proposalId) RUYI_EVENTS.emit('memory.proposal', { sessionId: session.id, proposalId: card.proposalId }); })
      .catch(() => { /* a missing suggestion is no fault of the turn */ });
  }
  return Object.freeze({ finish, refuse, planAtStart, outcome, proposeMemory });
})();
SessionExecutionHooks.endTurn = TurnEnd.finish;
SessionExecutionHooks.refuseTurn = TurnEnd.refuse;
SessionExecutionHooks.planAtStart = TurnEnd.planAtStart;
SessionExecutionHooks.turnOutcome = TurnEnd.outcome;
SessionExecutionHooks.proposeMemory = TurnEnd.proposeMemory;
