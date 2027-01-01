'use strict';
// For the unit tests of 05a: a clock that only moves when it is told to, and one Claude Code process as Ruyi sees it over its channel. No process, no waiting.
//   const time = ownClock(); … time.pass(300); time.active() // timers that are left; … time.restore();
//   const at = program(S, { check, began, takes }); at.says(event…); at.sent; at.kinds(); at.listeners();

// Date.now, setTimeout and clearTimeout of the whole process. Timers fire in order of their time; what they start takes part.
function ownClock() {
  const real = { now: Date.now, set: globalThis.setTimeout, clear: globalThis.clearTimeout }, timers = new Map();
  let now = real.now(), next = 0;
  Date.now = () => now;
  globalThis.setTimeout = (run, ms = 0, ...args) => { const timer = { id: ++next, at: now + Math.max(0, Number(ms) || 0), run: () => run(...args), ref: () => timer, unref: () => timer, hasRef: () => true }; timers.set(timer.id, timer); return timer; };
  globalThis.clearTimeout = timer => { timers.delete(timer?.id); };
  return {
    now: () => now, active: () => timers.size,
    pass(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...timers.values()].filter(timer => timer.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        timers.delete(due.id); now = Math.max(now, due.at); due.run();
      }
      now = until;
    },
    really: ms => new Promise(resolve => real.set.call(globalThis, resolve, ms)),   // the disk takes its own time
    restore() { Date.now = real.now; globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; },
  };
}
const settle = async (times = 8) => { for (let i = 0; i < times; i++) await new Promise(resolve => setImmediate(resolve)); };

// takes: what it says to `initialize`: true, false, or 'nothing'. answers: false = no control request gets an answer.
function program(S, { check, began = { mode: 'bypassPermissions', off: [] }, takes = true, answers = true, since = at => Date.now() - at, helpers, silence, more, onMissed = () => {} } = {}) {
  const sent = [], logged = [], checked = [], stuck = [], subscribers = new Set(); let now = began, n = 0, ended = 0;
  const host = { events: { subscribe: f => { subscribers.add(f); return () => subscribers.delete(f); } }, log: row => logged.push(row), id: () => 'ctl' + ++n, since, news: S.claudeTaskNews };
  const respond = (message, ok) => live.hear({ type: 'control_response', response: { subtype: ok ? 'success' : 'error', request_id: message.request_id } });
  const live = S.followClaudeRights(host, { began, wanted: async () => now, onMissed, check, helpers, silence, more, onStuck: done => stuck.push(done), onCheck: held => checked.push(held),
    write: message => {
      sent.push(message);
      const first = message.request?.subtype === 'initialize';
      if (message.type === 'control_request' && answers && !(first && takes === 'nothing')) queueMicrotask(() => respond(message, first ? takes : true));
      return true;
    } });
  return {
    live, sent, logged, checked, stuck, respond, settle, listeners: () => subscribers.size,
    kinds: () => sent.map(m => m.request?.subtype || m.type),
    says: (...events) => { for (const event of events) live.hear(event); },
    becomes: async next => { now = next; for (const f of [...subscribers]) f('session.second_folder'); await settle(); },
    // It asks about a change. -> the answer, once there is one.
    asks: (input, id = 'ask' + ++n) => { const mine = live.hear({ type: 'control_request', request_id: id, request: { subtype: 'hook_callback', callback_id: 'ruyi-read-only', input } }); return { mine, answer: () => sent.find(m => m.response?.request_id === id)?.response }; },
    // Its input is to end, as the engine says after an answer. -> how often it ended.
    end: () => { live.end(() => { ended += 1; sent.push({ type: 'END' }); }); return ended; }, ended: () => ended,
  };
}
// What it says of itself.
const system = (subtype, more = {}) => ({ type: 'system', subtype, ...more });
const said = {
  result: { type: 'result', subtype: 'success', result: 'x' }, running: system('session_state_changed', { state: 'running' }), idle: system('session_state_changed', { state: 'idle' }), init: system('init'),
  helper: (id = 'h1', call = 'agent_' + id) => system('task_started', { task_id: id, tool_use_id: call, task_type: 'local_agent' }), command: (id = 'c1') => system('task_started', { task_id: id, tool_use_id: 'bash_' + id, task_type: 'local_bash' }),
  over: (id = 'h1', status = 'completed') => system('task_notification', { task_id: id, status }), list: (...ids) => system('background_tasks_changed', { tasks: ids.map(id => ({ task_id: id })) }),
  // The other way it says that a helper has ended: a message with an envelope (04 parseClaudeTaskNotification).
  letter: (id = 'h1', call = 'agent_' + id) => ({ type: 'user', message: { role: 'user', content: `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>${call}</tool-use-id>\n<status>completed</status>\n<summary>done</summary>\n</task-notification>` } }),
  text: text => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  use: (name, input, id = 'u1') => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } }),
  back: (id, content = 'ok', error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] } }),
  step: (id = 'h1', uses = 1) => system('task_progress', { task_id: id, usage: { tool_uses: uses, total_tokens: uses * 10, duration_ms: Math.random() }, last_tool_name: 'Bash' }),
  // Nothing of this is work.
  noise: [{ type: 'keep_alive' }, system('status', { status: null }), system('api_retry', { attempt: 1 }), { type: 'rate_limit_event' }, { type: 'stream_event', event: { type: 'ping' } }, { type: 'control_response', response: { request_id: 'nobody' } }],
};
module.exports = { ownClock, program, said, system, settle };
