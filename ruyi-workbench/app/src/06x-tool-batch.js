// One answer of a model may ask for several tools: a batch. The main conversation (09) and the sub-agents (08) run their batches
// each in their own way (permissions, cards, hooks), but the rules of a batch are the same and live here, as plain state:
//   ids     every call of a conversation has an id of its own,
//   ledger  every call gets exactly one answer, right behind the request. A strict provider refuses a conversation for good otherwise,
//   checks  arguments that cannot be read, and a result that is fetched again because a compaction dropped it,
//   loops   the same call again and again, and results that bring nothing new.
// Whatever can be seen from outside (events, cards, hooks, logs) stays with the two loops.
// Filled by 07 and 10, so that this module stays outside the ring of modules that need each other.
const ToolBatchHooks = {};

// Some services start at call_1 with every answer, a few even repeat an id inside one. Then a card would show the result of
// another call, and Anthropic refuses the request. A repeated id gets the number of the round behind it, before anything reads it.
function createToolCallIds(history) {
  const used = new Set();
  for (const row of history) if (row?.role === 'assistant' && Array.isArray(row.tool_calls)) for (const tc of row.tool_calls) if (tc?.id != null) used.add(String(tc.id));
  return (calls, round) => {
    for (const tc of Array.isArray(calls) ? calls : []) {
      if (!tc || tc.serverSide) continue;   // the service ran this one itself and wants its item back as it was
      const id = String(tc.id ?? '');
      let next = id;
      for (let n = 1; !next || used.has(next); n++) next = `${id || 'call'}_${round}` + (n > 1 ? '_' + n : '');
      if (next !== id) tc.id = next;
      used.add(next);
    }
  };
}

const toolResultRow = (id, content) => ({ role: 'tool', tool_call_id: id, content });

// The answers of one batch. A second answer for the same call is dropped: two are as wrong as none.
function createToolBatchLedger(history, calls) {
  const open = new Map(calls.map(tc => [String(tc.id), tc]));
  return {
    answer(tc, content) {
      const row = toolResultRow(tc.id, content);
      if (open.delete(String(tc.id))) history.push(row);
      return row;
    },
    // The calls that have no answer yet, in their order.
    rest: () => [...open.values()],
  };
}

// The conversation ended in the middle of a batch (stopped, or an error): the calls that never ran get their answer now.
function closeLastToolBatch(history, content) {
  let end = history.length;
  while (end > 0 && history[end - 1]?.role === 'tool') end -= 1;
  const asked = history[end - 1];
  if (asked?.role !== 'assistant' || !Array.isArray(asked.tool_calls)) return;
  const answered = new Set(history.slice(end).map(row => String(row.tool_call_id)));
  for (const tc of asked.tool_calls) if (tc?.id != null && !answered.has(String(tc.id))) history.push(toolResultRow(tc.id, content));
}

// Arguments that are not a whole JSON object were cut off on the way, most often because the answer reached its limit. Such a call
// does not run: with {} in their place todo_write once emptied the list of tasks.
const TOOL_ARGS_CONTEXT_FULL = Object.freeze({
  turn: '请先压缩上下文或新开线程后重试',
  subagent: '请写短一点再试,或者直接根据已有的信息给出结论',   // it can neither compact nor open a thread
});
function toolArgsRefusal(tc, finishReason, kind) {
  if (tc.privacyError) return tc.privacyError;
  if (ToolBatchHooks.isProviderToolArgsObject(tc.rawArgs)) return null;
  const error = providerWireOutputLimited(finishReason) ? '工具调用参数被截断(模型输出达到上限),该调用未执行;请把内容拆小(分几次写入)后重试'
    : providerWireContextExceeded(finishReason) ? '工具调用参数被截断(上下文窗口已满),该调用未执行;' + TOOL_ARGS_CONTEXT_FULL[kind]
      : '工具调用参数不是完整的 JSON 对象,该调用未执行;请按工具的参数格式给出完整参数后重试';
  return { ok: false, argsInvalid: true, error };
}
// What speaks against a call before it runs. refusal: it does not run, and how says why; reminder: it runs, and its result carries this;
// refetch: what the compaction guard saw (10), for the log.
function createToolCallCheck(kind) {
  const fetchedAgain = ToolBatchHooks.createCompactionRefetchGuard();
  return (tc, step, history, finishReason) => {
    const refusal = toolArgsRefusal(tc, finishReason, kind);
    if (refusal) return { refusal, how: 'args_invalid' };
    if (step.exempt || step.waits) return {};   // asked again on purpose, and the answer differs each time
    const refetch = fetchedAgain(history, tc.name, tc.rawArgs, tc.wire);
    if (refetch.action === 'refuse') return { refetch, refusal: ToolBatchHooks.compactionRefetchRefusal(refetch.count), how: 'compaction_refetch_refused' };
    return refetch.action ? { refetch, reminder: ToolBatchHooks.compactionRefetchWarning(refetch.count) } : {};
  };
}

// The same call again and again: a word at the third time, no run at the fifth. The model then gets two chances to change its way.
const LOOP_GUARD_LIMITS = Object.freeze({ WARN_AT: 3, ABORT_AT: 5, RECOVERY_MAX: 2 });
const NO_PROGRESS_WARN_AT = 4;
// What the two loops say, and where they still differ.
const LOOP_GUARD_KINDS = Object.freeze({
  turn: {
    refused: '连续 5 次相同工具调用，已停止本轮以避免死循环',
    skipped: '本轮已因重复调用停止,该调用未执行',
    recovery: (tool, left) => `⚠ 你已连续 5 次以相同参数调用同一工具(${tool}),本轮已拒绝执行该调用。这通常是死循环信号。请改变策略:换用其它工具、调整参数、或说明为何需要重复执行。继续原样重试将被终止(剩余 ${left} 次恢复机会)。`,
    again: '检测到连续第 3 次相同调用;若结果不符合预期,请改变参数或换用其它工具,不要原样重试。',
    stale: n => `检测到连续 ${n} 次工具结果无新信息;若在反复检查同一状态,请改变策略或换用其它工具,不要原样重试。`,
    lookAroundWarnAt: 8,   // looking around in files and pages repeats itself more easily
    error: () => null,     // an error is news
  },
  subagent: {
    refused: '连续 5 次相同工具调用，已停止子任务以避免死循环',
    skipped: '子任务已因重复调用停止，该调用未执行',
    recovery: (tool, left) => `⚠ 你已连续 5 次以相同参数调用同一工具(${tool}),已拒绝执行。这通常是死循环信号。请改变策略:换用其它工具、调整参数、或说明为何需要重复。继续原样重试将被终止(剩余 ${left} 次恢复机会)。`,
    again: '第 3 次连续相同调用；若没有新信息，请换一种方法。',
    stale: n => `连续 ${n} 次工具结果无新进展(语义死循环嫌疑);请换思路或缩小范围`,
    lookAroundWarnAt: NO_PROGRESS_WARN_AT,
    error: (tc, result) => tc.name + '|error|' + String(result.error || ''),   // the same error is no progress, whatever was asked
  },
});
function createLoopGuard(kind) {
  const say = LOOP_GUARD_KINDS[kind], rules = ToolBatchHooks;
  let last = null, count = 0, recoveries = 0;   // the same call in a row
  let print = null, stale = 0;                   // the same result in a row
  const bareName = name => String(name || '').replace(/^.+?__/, '');
  const counted = (sig, state) => (sig === state.last ? { last: sig, count: state.count + 1 } : { last: sig, count: 1 });
  // Reading again harms nobody; waiting for something (exempt) is meant to be repeated.
  const tooOften = (n, bare) => n >= LOOP_GUARD_LIMITS.ABORT_AT && !rules.loopWarnOnly(bare);
  return {
    skipped: say.skipped,
    // Before a call runs. refusal: it does not run; recovery: the model gets another chance with this message.
    before(tc, args) {
      const bare = bareName(tc.name), exempt = rules.loopAbortExempt(bare, args);
      // A HyperLink component that waited its whole budget inside the call was waiting, not looping: after() takes the count back.
      const step = { tc, bare, exempt, waits: rules.loopRlinkResume(bare, args), was: [last, count] };
      if (exempt) return step;
      ({ last, count } = counted(tc.name + ' ' + tc.rawArgs, { last, count }));
      if (!tooOften(count, bare)) return step;
      step.refusal = { ok: false, error: say.refused, loopAborted: true };
      if (recoveries < LOOP_GUARD_LIMITS.RECOVERY_MAX) {
        const max = LOOP_GUARD_LIMITS.RECOVERY_MAX, remaining = max - ++recoveries;
        step.recovery = { attempt: recoveries, max, tool: bare, remaining, message: say.recovery(bare, remaining) };
        last = null; count = 0;
      }
      return step;
    },
    // Would one of these calls be refused, if they all ran?
    foresees(calls) {
      let state = { last, count };
      return calls.some(tc => {
        const bare = bareName(tc.name);
        if (rules.loopAbortExempt(bare, tc.rawArgs)) return false;
        state = counted(tc.name + ' ' + tc.rawArgs, state);
        return tooOften(state.count, bare);
      });
    },
    // After it ran. warning: what the result should say to the model; stale: how many results in a row brought nothing new;
    // moving: they had become many, and this one is new.
    after({ tc, bare, exempt, waits, was }, result) {
      const waited = waits && rules.loopRlinkWaited(result);
      // Another agent holds what this call needs, and asking again is what the answer told the model to do.
      if (waited || result?.code === 'resource_busy') [last, count] = was;
      const polling = exempt || waited;
      const now = polling ? null : result?.ok === false ? say.error(tc, result) : rules.resultFingerprint(result, tc.name);
      const again = now !== null && now === print, long = stale >= NO_PROGRESS_WARN_AT;
      let warning = '';
      if (count === LOOP_GUARD_LIMITS.WARN_AT && !polling && (!rules.loopWarnOnly(bare) || !now || again)) warning = say.again;
      print = now;
      stale = again ? stale + 1 : 0;
      const warnAt = rules.EXPLORATORY_TOOLS.has(bare) ? say.lookAroundWarnAt : NO_PROGRESS_WARN_AT;
      if (!warning && stale >= warnAt && stale % warnAt === 0) warning = say.stale(stale);
      return { warning, stale, moving: long && !again };
    },
  };
}

// A reminder travels inside the result, where the model reads it. A list or a frozen result goes without.
function remindInResult(result, reminders) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return;
  for (const [key, words] of Object.entries(reminders)) if (words) try { result[key] = words; } catch { /* frozen */ }
}
