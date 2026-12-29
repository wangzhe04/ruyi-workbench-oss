// 命令行引擎回合开头的两件事:超过阈值时先压缩,上一回合没读到的插话带进这条消息、交出去之前先在盘上记成读到。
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

// 引擎处理这几句可能要几分钟。这段时间里服务没了,盘上不能还写着「没读到」:下一条消息会把同一件事再吩咐一遍,邮件就发两次。
// 所以交出去之前先在盘上去掉标记;到最后都没有回应,再由收尾标回来。只改标记:页面这时写进线程的别的东西都留着。
async function tellWords(session, rows, told = true) {
  if (!rows.length) return;
  const mark = told ? list => wordsWereRead(list, session.turnSeq) : wordsWereNotRead;
  await mutateSession(session.id, saved => mark(saved.messages.filter(m => m?.steered && rows.some(row => row.createdAt === m.createdAt && row.turnSeq === m.turnSeq && row.content === m.content))), { writer: 'words_told' });
  mark(rows);
}
// 上一回合没轮到读的插话,整句带着附件放在这条消息前面。对话的恢复副本不够:它不带附件,长句会截短,压缩过之后根本不发。
// 斜杠命令必须在最前面,那一回合不带,留到下一条。模型一有回应就算读到了(读过的话再给一遍,事情会做两次);程序自己打出来的话、预算保护的说明不算回应。
function unheardWords(session, slashCommand) {
  const rows = slashCommand ? [] : session.messages.filter(row => row?.unheard === true);
  return { rows, text: rows.map(row => `[用户插话,上一回合没有读到] ${row.content}${buildAttachmentPrompt(row.attachments, { past: true })}${buildDeliveryRevisionPrompt(row.meta)}\n\n`).join('') };
}

