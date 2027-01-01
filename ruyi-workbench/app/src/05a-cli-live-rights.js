// 05a-cli-live-rights.js - 3.3:Claude Code 的回合跑到一半,用户改了权限档或关了「允许执行命令」「允许桌面控制」:告诉正在跑的那个进程。
// 它们的档位和关掉的工具是启动参数,修前一直管到这个回合结束,而线程上早就显示着新的那一档。
// Claude Code(交互模式,stdin 开着)认两条控制消息:set_permission_mode 与 apply_flag_settings。
// 本机 Claude Code 2.1.202 配本地假端点实测:下一个工具调用起就按新的走。
// 进程不认、没有回话、或根本递不进去(legacy 模式 stdin 已关)时不装作改成了:onMissed 让页面说清楚,要立刻停就按「停止」。

// host:{ events, log, id, since } —— 事件总线、日志、编号、不算睡眠的时钟（AwakeTime.since）都由调用方给,本模块不依赖别的模块。
// began / wanted():{ mode, off } —— 起进程时用的,和此刻该用的(off = 该拒的工具名)。apply(next, before, ask) 按 ask 里标着的递过去,回 { mode, off }:各自确认了没有。
// 档位和开关分开记,只记确认过的:一样没接住、另一样接住了,不能把没接住的也当成改好了。没确认的那一样,它此刻是什么样说不准,
// 下一次改动时不管看着变没变都再递一遍;同一个样子只说一次「没接住」。
function followCliRights(host, { began, wanted, apply, onMissed, onTaken = () => {} }) {
  let current = began, missed = {}, told = '', chain = Promise.resolve(), closed = false;
  const look = async () => {
    const next = closed ? current : await wanted(), before = current;
    const ask = { mode: missed.mode || next.mode !== before.mode, off: missed.off || JSON.stringify(next.off) !== JSON.stringify(before.off) };
    if (closed || !ask.mode && !ask.off) return;
    const taken = await Promise.resolve(apply(next, before, ask)).catch(() => ({}));
    if (closed) return;
    missed = { mode: taken.mode !== true, off: taken.off !== true };
    current = { mode: missed.mode ? before.mode : next.mode, off: missed.off ? before.off : next.off };
    if (ask.mode && !missed.mode) onTaken(next, before);
    const line = missed.mode || missed.off ? JSON.stringify(next) : '';
    if (line && line !== told) onMissed(next, missed);
    told = line;
  };
  const check = () => { chain = chain.then(look).catch(error => host.log({ kind: 'cli_rights_failed', error: String(error && error.message || error).slice(0, 200) })); return chain; };
  const leave = host.events.subscribe(name => { if (['session.permission_mode', 'session.desktop_tools', 'session.second_folder', 'config.written'].includes(name)) check(); });
  check();   // 从解析档位到进程起来隔着好几步,这中间改的也要补上
  return () => { closed = true; leave(); };
}

const CLAUDE_CONTROL_WAIT_MS = 10000;
// Claude Code 的控制消息:一问一答,按 request_id 对上。hear(evt) 认得就返回 true。
function claudeControl(host, write) {
  const waiting = new Map();
  const settle = (id, ok) => { const entry = waiting.get(id); if (!entry) return; waiting.delete(id); clearTimeout(entry.timer); entry.resolve(ok); };
  return {
    ask: (request, wait = CLAUDE_CONTROL_WAIT_MS) => new Promise(resolve => {
      const id = host.id('ctl'), timer = setTimeout(settle, wait, id, false);
      if (timer.unref) timer.unref();
      waiting.set(id, { resolve, timer });
      if (write({ type: 'control_request', request_id: id, request }) === false) settle(id, false);
    }),
    hear: evt => {
      if (!evt || evt.type !== 'control_response') return false;
      settle(String(evt.response && evt.response.request_id || ''), Boolean(evt.response && evt.response.subtype === 'success'));
      return true;
    },
    close: () => { for (const id of [...waiting.keys()]) settle(id, false); },
  };
}
// The check before Claude Code changes a file with a tool of its own, for a thread that has something read only (check: 03 cliWriteCheck). Its deny rules compare
// text, and in full auto it asks nobody: a folder under a short name, behind \\?\, as \\localhost\C$ or behind a subst drive passes them. So it asks Ruyi, as a
// PreToolUse hook. The hook is registered over the channel that is open already: no file, no port, no token, no program to start, nothing a thread could
// rewrite; `disableAllHooks` in somebody's settings does not switch it off, and the hooks of the person run beside it. Its own helpers are asked about too.
// Tried with 2.1.201 and 2.1.358, both on Windows:
//   no answer in time         the change is not made. An answer that is an error, or that it cannot read, lets it through: so a refusal is always a well formed one.
//   its input has ended       2.1.358 refuses every change, 2.1.201 lets every one through, also one that is being asked about. So its input ends late and in order (end),
//                             and never before it is killed.
//   registered in mid turn    2.1.358 asks from the next call on, 2.1.201 from the next message on. Until then the rules hold what they hold.
//   CLAUDE_CODE_SIMPLE        runs no hooks. A settings file can set it, so a thread could: check.env says no over this channel, which counts more than any file.
//   --bare                    is the same by the person's own hand. Then the rules are all there is, as with a version that does not know the request.
const CLAUDE_CHECK_ID = 'ruyi-read-only', CLAUDE_CHECK_SECONDS = 60, CLAUDE_CHECK_ANSWER_MS = 20000;
function claudeWriteCheck(host, control, write, check) {
  const open = new Set(); let registered = false;
  const hook = { matcher: check?.tools, hookCallbackIds: [CLAUDE_CHECK_ID], timeout: CLAUDE_CHECK_SECONDS };
  const reply = (id, no) => open.delete(id) && write({ type: 'control_response', response: { subtype: 'success', request_id: id,
    response: no ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: no } } : {} } });
  async function answer(id, call) {
    let timer, no = check.failed;
    open.add(id);
    try {
      const said = await Promise.race([check.judge(call), new Promise(resolve => { timer = setTimeout(resolve, CLAUDE_CHECK_ANSWER_MS); })]);
      if (typeof said === 'string') no = said;
    } catch (error) { host.log({ kind: 'cli_write_check_failed', error: String(error && error.message || error).slice(0, 200) }); }
    clearTimeout(timer);
    reply(id, no);
  }
  return {
    // -> true if it is new.
    register: () => {
      if (registered || !check) return false;
      registered = true;
      void control.ask({ subtype: 'initialize', hooks: { PreToolUse: [hook] } }, CLAUDE_CHECK_SECONDS * 1000).then(ok => { if (!ok) host.log({ kind: 'cli_write_check_missed' }); });
      return true;
    },
    hear: evt => {
      const request = evt && evt.type === 'control_request' ? evt.request : null;
      if (!request || request.subtype !== 'hook_callback' || request.callback_id !== CLAUDE_CHECK_ID) return false;
      void answer(evt.request_id, request.input || {});
      return true;
    },
    refuseOpen: () => { for (const id of [...open]) reply(id, check.failed); },
    registered: () => registered,
  };
}
// Has Claude Code still something to do after an answer? A message that was put in meanwhile, a helper or a command that goes on and after which it answers once more.
// It says so itself once check.env has asked for it (session_state_changed), 1-2 ms after the answer. 2.1.358 is not idle while a helper works, and lists what runs in
// the background; 2.1.201 is, so there its helpers are counted, and a command gets the five seconds that it gives one itself when its input has ended.
const CLAUDE_SILENT_MS = 600000, CLAUDE_COMMAND_MS = 5000, CLAUDE_NEXT_MS = 3000, CLAUDE_REST_MS = 300;
function claudeWorkLeft(since) {
  const helpers = new Set(), commands = new Set(), known = new Set(), woken = new Map();
  let heard = Date.now(), busy = null, listed = null, answered = false;
  const ended = id => { if (helpers.delete(id) || commands.delete(id)) answered = false; };
  const parts = evt => (Array.isArray(evt.message?.content) ? evt.message.content : []);
  const working = () => busy || listed > 0 || helpers.size > 0;
  return {
    hear(evt) {
      heard = Date.now();
      if (evt?.type === 'result') answered = true;
      // A helper that has ended and is written to works again, and 2.1.201 does not say so.
      else if (evt?.type === 'assistant') for (const part of parts(evt)) { if (part.name === 'SendMessage' && known.has(part.input?.to)) { woken.set(part.id, part.input.to); helpers.add(part.input.to); } }
      else if (evt?.type === 'user') for (const part of parts(evt)) { if (part.is_error && woken.has(part.tool_use_id)) helpers.delete(woken.get(part.tool_use_id)); }
      if (evt?.type !== 'system') return;
      if (evt.subtype === 'session_state_changed') busy = evt.state !== 'idle';
      else if (evt.subtype === 'background_tasks_changed' && Array.isArray(evt.tasks)) { if (listed > 0 && !evt.tasks.length) answered = false; listed = evt.tasks.length; }
      else if (evt.subtype === 'task_started') { const helper = /agent|workflow|teammate/.test(String(evt.task_type)); if (helper) known.add(evt.task_id); (helper ? helpers : commands).add(evt.task_id); }
      else if (evt.subtype === 'task_notification' || evt.subtype === 'task_updated' && /^(?:completed|failed|killed|stopped)$/.test(String(evt.patch?.status))) ended(evt.task_id);
    },
    working,
    // How long it still has to be silent before its input may end. A version that does not tell its state: no longer than to its next answer.
    rest() {
      const most = working() ? CLAUDE_SILENT_MS : commands.size ? CLAUDE_COMMAND_MS : busy === null ? (answered ? 0 : CLAUDE_SILENT_MS) : answered ? CLAUDE_REST_MS : CLAUDE_NEXT_MS;
      return most - since(heard);
    },
  };
}
// { hear, end, close }:一个 Claude Code 进程(主回合或工作流节点)跟着此刻的权限走。began / wanted() may carry hold: something is read only, so `check` is wanted.
// Made before the first message is written: the hook counts from the message on that comes after it.
function followClaudeRights(host, { began, wanted, write, onMissed, onTaken, check }) {
  const control = claudeControl(host, write), guard = claudeWriteCheck(host, control, write, check), left = claudeWorkLeft(host.since);
  let off = began.off, over = false, shut = null, timer = null;
  const deny = (names, env = check?.env) => control.ask({ subtype: 'apply_flag_settings', settings: { permissions: { deny: names }, ...(guard.registered() && env ? { env } : {}) } });
  const holding = rights => { if (rights.hold && guard.register()) void deny(off); return rights; };
  holding(began);
  const apply = async (next, _before, ask) => ({
    mode: !ask.mode || await control.ask({ subtype: 'set_permission_mode', mode: next.mode }),
    off: !ask.off || await deny(off = next.off),
  });
  const leave = followCliRights(host, { began, wanted: async () => holding(await wanted()), apply, onMissed, onTaken });
  // Its input is to end (close). With the check it could not ask any more then, and nothing that it still does would be written, in the own folder neither: so it ends when
  // it has nothing left to do, or when nothing is heard for long. Whatever runs then changes no file, and the program does not wait for it a second time.
  function look() {
    clearTimeout(timer);
    if (!shut) return;
    const rest = guard.registered() && !over ? left.rest() : 0;
    if (rest > 0) { timer = setTimeout(look, rest); timer.unref?.(); return; }
    const close = shut; shut = null;
    if (guard.registered()) { guard.refuseOpen(); void deny([...off, ...check.names], { ...check.env, ...(left.working() ? { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000' } : {}) }); }   // in this order, and before the end
    close();
  }
  return {
    end: close => { shut = close; look(); },
    // After a new answer whoever runs the turn decides anew: it ends, or it goes on with a message of Ruyi.
    hear: evt => { left.hear(evt); if (evt?.type === 'result') shut = null; else if (shut) look(); return control.hear(evt) || guard.hear(evt); },
    close: () => { over = true; clearTimeout(timer); leave(); control.close(); },
  };
}
