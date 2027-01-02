// 05a-cli-live-rights.js - 3.3:Claude Code 的回合跑到一半,用户改了权限档或关了「允许执行命令」「允许桌面控制」:告诉正在跑的那个进程。
// 它们的档位和关掉的工具是启动参数,修前一直管到这个回合结束,而线程上早就显示着新的那一档。
// Claude Code(交互模式,stdin 开着)认两条控制消息:set_permission_mode 与 apply_flag_settings。
// 本机 Claude Code 2.1.202 配本地假端点实测:下一个工具调用起就按新的走。
// 进程不认、没有回话、或根本递不进去(legacy 模式 stdin 已关)时不装作改成了:onMissed 让页面说清楚,要立刻停就按「停止」。

// host:{ events, log, id, since, news } —— 事件总线、日志、编号、不算睡眠的时钟（AwakeTime.since）、读事件的(04 claudeTaskNews)都由调用方给,本模块不依赖别的模块。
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
// Claude Code 的控制消息:一问一答,按 request_id 对上。hear(evt) 认得就返回 true。关了以后不再问。
function claudeControl(host, write) {
  const waiting = new Map(); let closed = false;
  const settle = (id, ok) => { const entry = waiting.get(id); if (!entry) return; waiting.delete(id); clearTimeout(entry.timer); entry.resolve(ok); };
  return {
    ask: (request, wait = CLAUDE_CONTROL_WAIT_MS) => closed ? Promise.resolve(false) : new Promise(resolve => {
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
    close: () => { closed = true; for (const id of [...waiting.keys()]) settle(id, false); },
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
// It confirms within a second or two, as soon as it reads its input. No work is given to it before that (ready). If it says no, or nothing for a few seconds, the work
// goes on with the rules alone, and the thread is told (onCheck false; true when it confirms after all).
const CLAUDE_CHECK_ID = 'ruyi-read-only', CLAUDE_CHECK_SECONDS = 60, CLAUDE_CHECK_ANSWER_MS = 20000, CLAUDE_READY_MS = 8000;
// answered(): one question less is open.
function claudeWriteCheck(host, control, write, check, { onCheck = () => {}, answered = () => {} }) {
  const open = new Map(); let ready = null, settle = () => {}, late = null, closed = false;   // open: the request -> what stops looking it up
  const hook = { matcher: check?.tools, hookCallbackIds: [CLAUDE_CHECK_ID], timeout: CLAUDE_CHECK_SECONDS };
  const drop = id => { const entry = open.get(id); if (!entry) return false; open.delete(id); clearTimeout(entry.timer); entry.stop.abort(); return true; };
  const reply = (id, no) => drop(id) && write({ type: 'control_response', response: { subtype: 'success', request_id: id,
    response: no ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: no.text } } : {} } });
  async function answer(id, call) {
    const stop = new AbortController(), tooLate = new Promise((_, gone) => stop.signal.addEventListener('abort', () => gone(Error('no answer in time')), { once: true }));
    tooLate.catch(() => {});
    drop(id);   // asked twice
    const entry = { stop, timer: setTimeout(() => stop.abort(), CLAUDE_CHECK_ANSWER_MS) };
    open.set(id, entry);
    let no = null;
    try {
      const said = await Promise.race([check.judge(call, stop.signal), tooLate]);
      if (said === '' || said?.text) no = said; else throw Error('not an answer');
    } catch (error) { no = check.failed(); if (open.get(id) === entry) host.log({ kind: 'cli_write_check_failed', error: String(error && error.message || error).slice(0, 200) }); }
    if (open.get(id) !== entry) return;
    reply(id, no); answered();
  }
  return {
    // -> true if it is new.
    register: () => {
      if (ready || !check || closed) return false;
      let said;
      ready = new Promise(resolve => { settle = resolve; });
      const tell = held => { clearTimeout(late); if (closed || said === held) return; said = held; if (!held) host.log({ kind: 'cli_write_check_missed' }); onCheck(held); settle(held); };
      const asked = control.ask({ subtype: 'initialize', hooks: { PreToolUse: [hook] } }, CLAUDE_CHECK_SECONDS * 1000);
      if (!check.env) return tell(false), true;   // it runs no hooks, whatever it says
      late = setTimeout(tell, CLAUDE_READY_MS, false); late.unref?.();
      void asked.then(tell);
      return true;
    },
    ready: () => ready,
    hear: evt => {
      const request = evt && evt.type === 'control_request' ? evt.request : null;
      if (!request || request.subtype !== 'hook_callback' || request.callback_id !== CLAUDE_CHECK_ID) return false;
      if (!closed) void answer(evt.request_id, request.input || {});
      return true;
    },
    asked: () => open.size,
    refuseOpen: () => { for (const id of [...open.keys()]) reply(id, check.failed()); },
    close: () => { closed = true; clearTimeout(late); for (const id of [...open.keys()]) drop(id); settle(false); },
  };
}
// Has Claude Code still something to do after an answer? A message that was put in meanwhile, a helper or a command that goes on and after which it answers once more.
// It says so itself once check.env has asked for it (session_state_changed), 1-2 ms after the answer. 2.1.358 is not idle while a helper works, and lists what runs in
// the background; 2.1.201 is, and has no list, so there helpers and commands are counted as they begin and end. Both answer once more when one has ended.
// A turn that is done has to be shown as done. So every wait has an end, and only what really moved puts it off (04 claudeTaskNews):
//   QUIET    something still runs, or it never said that it is idle. STILL: it says so again and again, and nothing moves.
//   STOP     it was told to stop what still runs: it mostly says a last word.
//   NEXT     the next answer should begin: after a helper, or after a message that it may have read already.   REST  nothing is left.   GONE  its input has ended, and it does not go.
// Once it works on a new message, or says that it runs anew, that is a turn like any other: it may be silent as long as one (silence). A little more, so that the watchdog of the turn comes first.
const CLAUDE_QUIET_MS = 120000, CLAUDE_STILL_MS = 600000, CLAUDE_STOP_MS = 5000, CLAUDE_NEXT_MS = 3000, CLAUDE_REST_MS = 300, CLAUDE_GONE_MS = 30000;
function claudeWorkLeft(host, asked, silence) {
  // listed: what it says itself that runs, and since: helpers that began after it said so. stopped: what was told to stop. woken: a message to a helper that had ended -> which; sure once it arrived.
  const helpers = new Set(), commands = new Set(), known = new Set(), since = new Set(), stopped = new Set(), woken = new Map(), calls = new Map(), marks = new Map();
  let moved = Date.now(), alive = moved, busy = null, listed = null;
  // done: the last thing was an answer. failed: that one was an error. put: a message that was put in. sure: it came after the answer, so there will be another; alone: and that one is for it.
  let done = false, failed = false, again = false, expects = false, put = null, halting = false;   // halting: it was told to stop, and has not begun anything since
  const now = () => { moved = alive = Date.now(); };
  const begins = id => { helpers.add(id); since.add(id); stopped.delete(id); };
  const wakes = id => [...woken.values()].includes(id), sure = id => { for (const [call, of] of woken) if (of === id) woken.delete(call); };
  const ended = (id, call) => { const name = helpers.has(id) || commands.has(id) ? id : call && calls.get(call); since.delete(name); if (helpers.delete(name) || id && commands.delete(name)) expects ||= done; };
  const open = () => (listed ? [...new Set([...listed, ...since])] : [...helpers, ...commands]);
  const answered = () => { if (put?.sure) put = put.alone ? null : { at: Date.now() }; };
  return {
    hear(evt) {
      const news = host.news(evt);
      const same = news.mark && marks.get(news.mark.id) === news.mark.text;
      if (news.mark) marks.set(news.mark.id, news.mark.text);
      if (news.real || news.mark && !same) now(); else if (news.alive || same) alive = Date.now();
      if (news.answer) { done = true; failed = news.failed; again = expects = false; answered(); }
      for (const one of news.starts) { if (one.helper) { known.add(one.id); sure(one.id); begins(one.id); } else { commands.add(one.id); stopped.delete(one.id); } if (one.call) calls.set(one.call, one.id); }
      for (const one of news.ends) { if (woken.has(one.call) && !news.lost.includes(one.call)) sure(woken.get(one.call)); ended(one.id, one.call); }
      // A helper that has ended and is written to works again, and 2.1.201 does not say so.
      for (const one of news.wakes) if (known.has(one.id) && (!helpers.has(one.id) || wakes(one.id))) { woken.set(one.call, one.id); begins(one.id); }
      for (const call of news.lost) { const id = woken.get(call); if (woken.delete(call) && !wakes(id)) { helpers.delete(id); since.delete(id); } }
      if (news.listed) { if (listed?.length && !news.listed.length) expects ||= done; listed = news.listed; since.clear(); for (const id of [...helpers]) if (!listed.includes(id)) helpers.delete(id); }
      if ((news.state === 'running' && busy !== true || news.begins) && done) { now(); again = true; done = expects = halting = false; }
      if (news.state === 'idle' && busy !== false) now();
      if (news.state) busy = news.state === 'running';
      if (news.state === 'idle' && again) { again = false; done = true; answered(); }
    },
    // Helpers that were at work before anybody listened (05 knows them).
    knows(rows) { for (const { id, call } of rows) if (id) { known.add(id); begins(id); if (call) calls.set(call, id); } },
    tookMessage() { const alone = busy === false && !expects && !open().length && !(put && (put.sure || host.since(put.at) < CLAUDE_NEXT_MS)); now(); put = { at: moved, sure: done, alone }; },
    moves: now,
    // What still runs is to stop. -> what was not told so yet.
    stop() { const left = open().filter(id => !stopped.has(id)); for (const id of left) stopped.add(id); if (left.length) { now(); halting = true; } return left; },
    open, failed: () => failed,
    // It works on something that has no answer yet.
    again: () => again || Boolean(put?.sure),
    resting: () => host.since(moved),
    // How long it may still be silent before its input ends.
    rest() {
      const most = (limit, from = moved) => limit - host.since(from);
      if (asked()) return CLAUDE_NEXT_MS;   // looked at again with the answer
      if (again) return most(silence + 10000, alive);
      if (put?.sure) return Math.min(most(Math.min(silence + 10000, CLAUDE_QUIET_MS), alive), most(CLAUDE_STILL_MS));   // it says at once when it begins with it
      const runs = open();
      if (runs.length || busy) return (runs.length ? runs.every(id => stopped.has(id)) : halting) ? most(CLAUDE_STOP_MS) : Math.min(most(CLAUDE_QUIET_MS, alive), most(CLAUDE_STILL_MS));
      return Math.max(most(expects || busy === null && put ? CLAUDE_NEXT_MS : busy === null ? 0 : CLAUDE_REST_MS), put ? most(CLAUDE_NEXT_MS, put.at) : 0);
    },
  };
}
// One Claude Code process (main turn, step of a crew) goes by the rights of this moment. began / wanted() may carry hold: something is read only, so `check` is wanted.
// Made before the first message is written: the hook counts from the message on that comes after it.
//   guarded()      it has to ask. Until then, and for a thread with nothing read only always, this does nothing but pass rights on: end(close) closes at once.
//   ready()        a promise: the check is confirmed (true), or it is not and the rules are all there is (false).
//   hear(evt)      every event. -> true: between the two programs, for nobody else (an account, the text of a file).
//   end(close)     the only way its input ends. tookMessage(): a message was put in, so not now. helpers(): see knows.
//   more()         somebody may have a message that was not put in yet: asked once more before the end. -> true: now it was.
//   onStuck(done)  end it: it does not go though it is done, or (false) it was at work again and has been silent for too long. cut(): that was it, and it was done.
//   dispose()      stopped, replaced or gone: nothing is answered, asked or ended any more, and no timer or listener is left.
function followClaudeRights(host, { began, wanted, write, onMissed, onTaken, check, onCheck, helpers = () => [], silence = CLAUDE_STILL_MS, more = () => false, onStuck = () => {} }) {
  let off = began.off, shut = null, timer = null, going = null, over = false, guarded = false, cut = false;
  const control = claudeControl(host, write), guard = claudeWriteCheck(host, control, write, check, { onCheck, answered: () => look() }), left = claudeWorkLeft(host, guard.asked, silence);
  const deny = (names, env = check?.env) => control.ask({ subtype: 'apply_flag_settings', settings: { permissions: { deny: names }, ...(guarded && env ? { env } : {}) } });
  const holding = rights => { if (rights.hold && guard.register()) { guarded = true; void deny(off); return true; } return false; };
  holding(began);
  const apply = async (next, _before, ask) => ({
    mode: !ask.mode || await control.ask({ subtype: 'set_permission_mode', mode: next.mode }),
    off: !ask.off || await deny(off = next.off),
  });
  const leave = followCliRights(host, { began, wanted: async () => { const next = await wanted(); if (!over && holding(next)) left.knows(helpers()); return next; }, apply, onMissed, onTaken });
  // Its input is to end (shut). It could not ask any more then, and nothing that it still does would be written, in the own folder neither: so it ends when it has nothing
  // left to do, or has been silent for long. What runs even then is stopped first; it mostly says a last word about that.
  function look() {
    clearTimeout(timer);
    if (!shut || over) return;
    const rest = left.rest();
    if (rest > 0) { timer = setTimeout(look, rest); timer.unref?.(); return; }
    if (left.again()) { shut = null; host.log({ kind: 'cli_silent_again' }); return onStuck(false); }
    const stops = left.stop();
    for (const id of stops) void control.ask({ subtype: 'stop_task', task_id: id });
    if (stops.length) return look();
    if (more()) return;   // tookMessage has looked again
    const close = shut, running = left.open(); shut = null;
    guard.refuseOpen(); void deny([...off, ...check.names], { ...check.env, ...(running.length ? { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000' } : {}) });   // in this order, and before the end
    left.moves(); close(); gone();
  }
  // Whatever it says meanwhile: only what moves keeps it.
  function gone() {
    if (over) return;
    const rest = CLAUDE_GONE_MS - left.resting();
    if (rest > 0) { going = setTimeout(gone, rest); going.unref?.(); return; }
    cut = true; host.log({ kind: 'cli_did_not_go' }); onStuck(true);
  }
  return {
    guarded: () => guarded,
    cut: () => cut && !left.failed(),
    ready: () => guard.ready(),
    end: close => { if (!guarded || over) return close(); shut = close; look(); },
    tookMessage: () => { if (guarded) { left.tookMessage(); look(); } },
    hear: evt => {
      if (!guarded) return control.hear(evt);
      const mine = evt?.type === 'control_request' && guard.hear(evt);
      if (mine) left.moves(); else left.hear(evt);
      if (evt?.type === 'result') shut = null; else look();   // after a new answer whoever runs the turn decides anew: it ends, or it goes on with a message of Ruyi
      return control.hear(evt) || mine;
    },
    dispose: () => { if (over) return; over = true; shut = null; clearTimeout(timer); clearTimeout(going); leave(); guard.close(); control.close(); },
  };
}

// ── What the person says while Claude Code works: has its model read it? ──
// A message that is put in waits in the queue of the program, which gives it to the model with its next request: after the tools of this answer, or in a run of its own after the answer.
// It does not say which (measured with 2.1.201 and 2.1.358), so this goes by what it does say:
//   not read  no request that was made after it has been answered.
//   read      a request was made a good while after it (CLAUDE_TAKES_MS: it has looked at its input since), and the model answers that one. Or one around the same moment, and it has
//             done all there was and ended by itself: what that request did not hold had a run of its own.
//   maybe     a request was made around the same moment, or nobody knows when.
// When it makes a request it says so ("requesting") if it streams its answers. Otherwise that was somewhere between the last result of a tool, or the start of the run, and the answer.
const CLAUDE_TAKES_MS = 2000, MAYBE_GIVEN = '可能已经给过你一次,照它做过的就不要再做';
const maybeGiven = text => text.replace(/^\[(用户插话|管家插话|编排者插话)\]/, `[$1,${MAYBE_GIVEN}]`);
// again: what the program before this one was given and has not certainly read. It waits like everything that is said before the first message (05 followClaudeTurn first).
// A word: { envelope, row (in the thread), steerId, at (0: not written yet), state, doubt (a program before this one may have had it) }.
function claudePutIn(again = []) {
  let requested = false;   // a request may have taken the first message even if no answer came back
  const words = []; let next = null, request = null, over = false, spoke = false;   // over: its last run has ended well. spoke: its model has said something
  function put(given, waits = false) {
    const word = { ...given, state: 'unread', at: waits ? 0 : Date.now() };
    if (word.row?.nativeQuestionId) word.beforeAnswer = request;
    words.push(word); if (word.row) word.row.unheard = 'maybe';
  }
  for (const word of again) {
    const envelope = structuredClone(word.envelope), part = envelope.message.content.find(one => one.type === 'text');
    const doubt = word.state === 'maybe'; if (doubt && part) part.text = maybeGiven(part.text);
    put({ ...word, envelope, doubt }, true);
  }
  function judge(said) {
    spoke ||= said;
    for (const word of words) {
      if (word.state === 'read' || !word.at) continue;
      // Some versions omit message ids and request boundaries. A further part might still belong to the question: only an end of its own tells.
      if (word.beforeAnswer === request && !request.id && said) Object.assign(word, { state: 'maybe', replied: true });
      if (word.beforeAnswer === request || (request.made || request.seen) < word.at) continue;
      if (said && word.row?.nativeQuestionId) word.replied = true;
      word.state = said && (request.first || request.after) - word.at >= CLAUDE_TAKES_MS ? 'read' : 'maybe';
      if (word.state === 'read' && word.row) delete word.row.unheard;
    }
  }
  return {
    put, waiting: () => words.filter(word => !word.at),
    written(envelope) { const word = words.find(one => one.envelope === envelope); if (word) word.at = Date.now(); },
    hear(evt) {
      if (!evt || evt.parent_tool_use_id) return;   // a helper of its own
      const { type, subtype } = evt, parts = Array.isArray(evt.message?.content) ? evt.message.content : [], now = Date.now();
      const begins = type === 'system' && subtype === 'init';
      if (type === 'result') over = evt.is_error !== true && (!subtype || subtype === 'success'); else if (begins) over = false;
      if (begins || type === 'user' && parts.some(part => part?.type === 'tool_result')) next = { after: now };
      else if (type === 'system' && subtype === 'status' && evt.status === 'requesting') {
        next ||= { after: 0 }; next.first ||= now; next.made = now; requested = true;
        for (const word of words) if (word.row?.nativeQuestionId && word.at && word.state === 'unread') word.state = 'maybe';
      }
      const starts = type === 'stream_event' && evt.event?.type === 'message_start', whole = type === 'assistant' && parts.length > 0 && evt.message.model !== '<synthetic>';   // that one is a sentence of the program about a failure
      if (!starts && !whole && !(type === 'stream_event' && /^content_block_/.test(evt.event?.type))) return;
      const id = starts ? evt.event.message?.id : whole ? evt.message.id : '';
      // Each part of an answer comes by itself, and the result of its first tool may come before its last part: that is no new answer.
      if (!request || starts || whole && (id ? id !== request.id : next?.after)) { request = { after: 0, ...next, id, seen: now }; next = null; }
      requested = true; judge(!starts);
    },
    // The program is gone, or another takes its place. done: it ended by itself. -> what it has not certainly read; the rows say so.
    left(done) {
      const open = words.filter(word => word.state !== 'read' && !(done && over && word.state === 'maybe' && (!word.row?.nativeQuestionId || word.replied)));
      for (const word of words) if (word.row) delete word.row.unheard;
      for (const word of open) { if (word.doubt) word.state = 'maybe'; if (word.row) word.row.unheard = word.state === 'maybe' ? 'maybe' : true; }
      return open;
    },
    spoke: done => spoke || done && over,   // so it has read what came with its first message
    model: () => ({ requested, spoke }),
  };
}
