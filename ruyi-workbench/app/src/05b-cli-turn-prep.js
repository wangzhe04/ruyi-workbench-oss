// 命令行引擎回合开头的两件事:超过阈值时先压缩,上一回合没读到的插话带进这条消息。还有回合里插进去的话:模型读到没有,没读到的怎么办。
// 原来住在 Kimi Code 的桥接里,Claude Code 一直在用;桥接删掉时搬到这里。
async function replaceSessionObject(target, fresh) {
  if (!target || !fresh) return;
  for (const key of Object.keys(target)) if (!Object.prototype.hasOwnProperty.call(fresh, key)) delete target[key];
  Object.assign(target, fresh);
}

// hunt2-engines#7:命令行引擎回合前自动压缩的滞回与失败退避。修前每个回合都会重判、重试:外部摘要模型坏了时每回合都再烧一次摘要调用。
//   ① 成功后:runAgentExternalCompact 已把压后实测写进 session.autoCompactWatermark,这里照 10
//      runAutoCompaction 的口径把触发线抬到 max(阈值线, 水位 + max(2K, 2% 窗口)) —— 两路引擎同一种滞回。
//   ② 失败后:只在内存里记「哪条会话、在多少 token 时、何时失败」(不进会话头:它是运行时退避,重启即清零合理);
//      冷却期内且上下文没有再涨过一个重武装余量,就不再尝试。
const AGENT_AUTO_COMPACT_FAIL_COOLDOWN_MS = 10 * 60 * 1000;
const agentAutoCompactFailures = new Map();   // sessionId -> { at, tokens }
function agentAutoCompactTrigger(session, threshold, limit) {
  const base = threshold * limit;
  const rearmMargin = Math.max(2000, Math.round(limit * 0.02));
  const wm = Number(session && session.autoCompactWatermark);
  return { trigger: Number.isFinite(wm) && wm > 0 ? Math.max(base, wm + rearmMargin) : base, rearmMargin };
}
function agentAutoCompactBackingOff(sessionId, used, rearmMargin) {
  const failed = agentAutoCompactFailures.get(String(sessionId || ''));
  if (!failed) return false;
  if (Date.now() - failed.at >= AGENT_AUTO_COMPACT_FAIL_COOLDOWN_MS || used >= failed.tokens + rearmMargin) {
    agentAutoCompactFailures.delete(String(sessionId || ''));
    return false;
  }
  return true;
}
function noteAgentAutoCompactFailure(sessionId, used) {
  agentAutoCompactFailures.set(String(sessionId || ''), { at: Date.now(), tokens: Number(used) || 0 });
  while (agentAutoCompactFailures.size > 500) agentAutoCompactFailures.delete(agentAutoCompactFailures.keys().next().value);
}

// Called before a command line turn. Only an explicitly selected compaction model compacts here, on the latest measured CLI usage.
// Without one the program compacts for itself.
async function maybeAutoCompactAgentSession(session, config, cliAdapter, onEvent, signal) {
  try {
    if (!config.compactProviderId) return false;
    const threshold = Number(config.autoCompactThreshold) || 0.85;
    const used = lastSessionContextTokens(session);
    const limit = (await agentConversationContextMeta({ ...config, agentCliType: cliAdapter.id }, session)).contextWindow;
    const armed = limit > 0 ? agentAutoCompactTrigger(session, threshold, limit) : null;
    if (signal?.aborted || !(used > 0 && armed && used >= armed.trigger) || agentAutoCompactBackingOff(session.id, used, armed.rearmMargin)) return false;
    onEvent({ type: 'compact', mode: 'external-summary', phase: 'started', trigger: 'auto', beforeTokens: used, contextWindow: limit });
    const result = await runAgentExternalCompact(session.id, config, 'auto', false, signal);
    if (signal?.aborted) return false;
    if (!result.ok) {
      noteAgentAutoCompactFailure(session.id, used);
      onEvent({ type: 'compact', mode: 'external-summary', phase: 'failed', error: result.error });
      return false;
    }
    agentAutoCompactFailures.delete(String(session.id));
    await replaceSessionObject(session, await loadSession(session.id));
    onEvent({ type: 'compact', mode: 'external-summary', phase: 'completed', trigger: 'auto', beforeTokens: result.beforeTokens, afterTokens: result.afterTokens });
    return true;
  } catch (error) {
    try { onEvent({ type: 'compact', mode: 'external-summary', phase: 'failed', error: (error && error.message) || String(error) }); } catch { /* ignore */ }
    return false;
  }
}

function formatQuestionGuidance(answer) {
  const text = String((answer && answer.content) || '').trim() || '(user supplied no answer)';
  return `<workbench_user_answer>\n${text}\n</workbench_user_answer>\nContinue the current task using this answer. Do not ask the same question again.`;
}

// ── What the person says while Claude Code works ──
// `unheard` on such a row (02): true: no model has had it. 'maybe': a program was given it, and nobody knows whether its model had it. While a program has them they stand as 'maybe' on the
// disk. Both kinds of interruption go along with the next message, the second one with a warning. An uncertain native answer waits for an explicit retry.
// 上一回合没轮到读的插话,整句带着附件放在这条消息前面。对话的恢复副本不够:它不带附件,长句会截短,压缩过之后根本不发。
// 斜杠命令必须在最前面,那一回合不带,留到下一条。程序自己打出来的话、预算保护的说明不算模型的回应。
// What this turn gives by itself: the words of the program before (putIn), and the message. The person may have sent an unread sentence anew: then the message is that sentence, and it is not said twice.
const filesOf = row => JSON.stringify((row.attachments || []).map(file => file?.id || file?.path || file?.name));
function unheardWords(session, slashCommand, { putIn = [], ...sent } = {}) {
  const same = row => row.content === sent.message && conversationSpeaker(row) === conversationSpeaker({ role: 'user', meta: sent.messageMeta }) && filesOf(row) === filesOf(sent);
  const rows = slashCommand ? [] : session.messages.filter(row => row?.unheard && !putIn.some(word => word.row === row)
    && (!row.nativeQuestionId || row.unheard === true || same(row)));
  const text = rows.filter(row => !same(row)).map(row =>
    row.nativeQuestionId ? formatQuestionGuidance(row) + '\n\n' :
    steerPrefix(row, row.unheard === true ? '上一回合没有读到' : MAYBE_GIVEN) + `${row.content}${buildAttachmentPrompt(row.attachments, { past: true })}${buildDeliveryRevisionPrompt(row.meta)}\n\n`).join('') + (rows.some(row => row.unheard === 'maybe' && same(row)) ? `[下面这句${MAYBE_GIVEN}]\n\n` : '');
  return { rows, was: new Map(rows.map(row => [row, row.unheard])), text };
}
// Before the program gets them, and (told false) when it did not start after all. 只改标记:页面这时写进线程的别的东西都留着。
async function tellWords(session, heard, told = true) {
  if (!heard.rows.length) return;
  const mark = (row, as) => { row.unheard = told ? 'maybe' : heard.was.get(as); };
  await mutateSession(session.id, saved => {
    for (const m of saved.messages) { const row = m?.steered && heard.rows.find(one => samePutIn(one, m)); if (row) mark(m, row); }
  }, { writer: 'words_told' });
  for (const row of heard.rows) mark(row, row);
}
// The program is gone. answered: its model has said or done something, so it has read what stood in front of the message. left: what it was given while it worked and has not certainly read: that
// stands in the thread by itself, not in an answer that knows nothing of it.
function settleWords(session, heard, answered, left, segments, model) {
  for (const row of heard.rows) {
    row.unheard = heard.was.get(row);
    if (row.nativeQuestionId && !model.spoke) {
      if (model.requested) row.unheard = 'maybe';
    } else if (answered) wordsWereRead([row], session.turnSeq);
  }
  segments.leaveOutSteers(left.map(word => word.steerId));
  return left;
}
function samePutIn(one, row) {
  return one?.steered && one.nativeQuestionId === row.nativeQuestionId && one.createdAt === row.createdAt && one.turnSeq === row.turnSeq && one.content === row.content;
}
// A newer turn takes the place of this one. Its copy of the thread may have been read before something was put in here, or before that was given to the program: what is known here goes along with it.
function handOverWords(from, to) {
  for (const row of from.messages.filter(one => one?.steered)) {
    const its = to.messages.find(one => samePutIn(one, row));
    if (!its) { if (Number(row.turnSeq) === Number(from.turnSeq)) to.messages.push(structuredClone(row)); }
    else if (row.unheard) its.unheard = row.unheard; else delete its.unheard;
  }
}
