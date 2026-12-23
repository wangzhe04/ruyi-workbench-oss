// The end of a turn. The provider engine (09), Claude Code (05) and Kimi Code (05b) hand over what they know as plain data.
// Everything that has to happen once when a turn is over happens here, in one order: the files that changed, the summary with
// its works and the delivery evidence, the message, the title, what the page changed meanwhile, the result of the task, the
// last save, and then the notices. An engine keeps no copy of a step. dev-harness/unit/turn-end.test.js runs the same turn
// through all three and pins what is left behind.
// Nobody calls this file: it binds SessionExecutionHooks.endTurn and refuseTurn, and so stays outside the ring of modules.
const TurnEnd = (() => {
  // Who answered, as the hooks and the log want it. `who` is what also stands on the message, for the badge.
  const idsOf = turn => ({ traceId: turn.traceId, sessionId: turn.session.id, turnSeq: turn.session.turnSeq, engine: turn.who.engine });
  async function tellHooks(turn, { ok, stopped, errorClass, error, exitCode, replyLength, toolCalls, usage }) {
    const about = { ...idsOf(turn), providerId: turn.who.providerId, model: turn.who.model || 'default' };
    if (errorClass || !ok && !stopped) await AgentLoopHooks.dispatchAgentLoopHooks('onError', { ...about, aborted: stopped, exitCode, errorClass, error });
    await AgentLoopHooks.dispatchAgentLoopHooks('onTurnEnd', { ...about, ok, aborted: stopped, exitCode, errorClass, durationMs: Date.now() - turn.startedAt, replyLength, toolCalls, usage });
  }

  // The page and the programs of a command-line engine write to disk while the turn runs, and this copy of the conversation is
  // older. What they changed is read again before the last save, or that save would take it back. todos: a provider turn
  // (todo_write runs in this process) and a Kimi turn that wrote a plan have the newer ones here (`ownTodos`).
  async function readChanges(session, ownTodos) {
    try {
      const disk = await loadSession(session.id);
      if (!disk) return;
      if (!ownTodos && Array.isArray(disk.todos)) session.todos = disk.todos;
      for (const key of ['skills', 'memories', 'memoryExclusions']) if (Array.isArray(disk[key])) session[key] = disk[key];
      if (typeof disk.memoriesExplicit === 'boolean') session.memoriesExplicit = disk.memoriesExplicit;
      mergeMissionBeforeSave(session, disk);
    } catch { /* keep what is in memory */ }
  }

  // session, message, executionOwner, onEvent, segments, workingDir, baseline, startedAt, traceId: the turn as it was started.
  // who: { engine, model, … } as it stands on the message; source: where the message came from; writer: name of the save in the log.
  // text, thinking, toolCalls, usage, nativeAgents, stderr: what the engine said and did. summaryText: when not all of text.
  // ok, stopped, errorClass, error, exitCode: how it went. ledger: rows for the usage book. log: more fields and rows for the log.
  // ownTodos, ownHistory (provider history kept here), recovered (the summary that replaced a lost native history was used),
  // incomplete: { reason, tierOf } and failure: more for the result of a provider turn.
  async function finish(turn) {
    const { session, onEvent, who, text, toolCalls, stopped, errorClass, error, exitCode, usage } = turn, ok = turn.ok && !stopped;
    await reconcileWorkspaceTurnBaseline(turn.baseline, session.id, session.turnSeq).catch(() => {});
    const works = await RuyiHyperLink.takeResults(session);
    const summary = buildTurnSummary(session.turnSeq, toolCalls, who.engine, await turnJournalEntries(session.id, session.turnSeq), turn.workingDir, works.links);
    if (works.news.length) summary.news = works.news;
    if (typeof DeliveryHooks.capture === 'function') await DeliveryHooks.capture(session, summary, { startedAt: turn.startedAt, finalText: text }).catch(() => {});
    if (turn.recovered && ok) { delete session.agentRecoverySummary; delete session.agentRecoverySource; }
    // Nothing of an ended turn may be stored as still running.
    turn.segments.finalizeAll(stopped ? '回合被停止,进行中的工具已中断' : '回合结束,进行中的工具未完成');
    session.messages.push({
      role: 'assistant', content: text, turnSeq: session.turnSeq, thinking: turn.thinking || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined, segments: turn.segments.snapshot(), nativeAgents: turn.nativeAgents?.length ? turn.nativeAgents : undefined,
      turnSummary: summary, usage: usage || undefined, traceId: turn.traceId, createdAt: nowIso(), source: stopped ? 'aborted' : turn.source, ...who, exitCode,
    });
    if (turn.stderr) session.messages.push({ role: 'system', content: redact(turn.stderr), createdAt: nowIso(), source: 'stderr' });
    if (turn.ownHistory) session.providerHistoryCursor = session.messages.length;
    if (isUntitledSessionTitle(session.title)) session.title = sessionAutoTitle(turn.message) || 'Session';
    session.summary = sessionAutoSummary(turn.summaryText || text) || session.summary || '';
    await readChanges(session, turn.ownTodos);
    // A task that this turn completed gets its result here: after the message, which the result quotes, and after the ledger
    // on disk was merged, which would replace the result again.
    const how = session.__missionFinalizeHow;
    if (how) {
      delete session.__missionFinalizeHow;
      try { if (await finalizeMissionAfterTurn(session, how)) onEvent({ type: 'mission', mission: session.mission }); } catch { /* the turn ends all the same */ }
    }
    // A newer turn may own the conversation by now. Then nothing is saved over it and this turn is not announced as its last.
    const superseded = !(await saveTurnFinalSession(session, turn.writer, { executionOwner: turn.executionOwner })), overtaken = superseded ? { superseded } : {};
    if (!superseded) works.told();
    if (!superseded) RUYI_EVENTS.emit('thread.done', { sessionId: session.id, summary: String(session.summary || '').slice(0, 160) });
    // The tokens are spent either way.
    for (const row of turn.ledger || []) appendUsageLedger(row);
    onEvent({ type: 'turn_summary', ...summary });
    onEvent({ type: 'process', state: stopped ? 'stopped' : 'idle' });
    if (session.mission && !superseded) await bumpMissionChangeSeq(session.id, {
      type: errorClass || !ok && !stopped ? 'failure' : 'progress', cursor: { turnSeq: session.turnSeq, engine: who.engine },
      detail: { ok, aborted: stopped, errorClass: errorClass || '', filesChanged: summary.filesChanged.length, artifacts: summary.artifacts.length, commands: Number(summary.commands) || 0 },
    });
    await tellHooks(turn, { ok, stopped, errorClass, error, exitCode, replyLength: text.length, toolCalls: toolCalls.length, usage: turn.usageOf });
    logEvent({ kind: 'turn_end', ...idsOf(turn), provider: who.providerId, ...turn.log, ok, exitCode, replyLen: text.length, tools: toolCalls.length, aborted: stopped, errorClass, durationMs: Date.now() - turn.startedAt, ...overtaken });
    for (const row of turn.logRows || []) logEvent({ ...row, durationMs: Date.now() - turn.startedAt });
    // No complete answer, but the turn ran through: the scheduler has to know whether something was already done (13s).
    const { reason = '', tierOf } = ok && !superseded && turn.incomplete || {};
    onEvent({ type: 'result', ok, exitCode, aborted: stopped, error, errorClass,
      ...(reason ? { incompleteReason: reason, ...(turnEffectsApplied(summary, toolCalls, tierOf) ? { effectsApplied: true } : {}) } : {}), ...(turn.failure || {}), ...overtaken });
  }

  // A turn that could not even start: no program, no address or no model. It says so in the conversation. It has done nothing,
  // so there is nothing to sum up, and what the thread was still to be told waits for the next turn.
  async function refuse(turn) {
    const { session, onEvent, text, errorClass, error } = turn;
    session.messages.push({ role: 'assistant', content: text, segments: [{ id: 'segment-1', type: 'text', text }], traceId: turn.traceId, createdAt: nowIso(), source: 'fallback' });
    if (turn.ownHistory) session.providerHistoryCursor = session.messages.length;
    await saveSession(session, { executionOwner: turn.executionOwner });
    onEvent({ type: 'assistant_delta', text });
    await tellHooks(turn, { ok: false, stopped: false, errorClass, error, toolCalls: 0 });
    onEvent({ type: 'result', ok: false, ...turn.result });
  }
  return Object.freeze({ finish, refuse });
})();
SessionExecutionHooks.endTurn = TurnEnd.finish;
SessionExecutionHooks.refuseTurn = TurnEnd.refuse;
