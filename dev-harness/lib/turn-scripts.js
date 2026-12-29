'use strict';
// Scripts for whole turns, drawn from a seed: what the provider answers, and what happens to the thread meanwhile.
//  - batches(work): random batches of tool calls (size, kind, repeated and missing ids, a loop, an interruption). unit/tool-batch-pairing
//    judges one version of server.js with them.
//  - drawTurn(seed, work): one case for ../turn-differential.js, which plays it on two versions. The theme goes round with the seed, so
//    that `THEMES.length` cases in a row have each theme once; protocol, language, layout and the rest are drawn.
// Plain data only: the program that plays a script is lib/turn-recorder.js.
const path = require('node:path');

// A small random generator with a seed (mulberry32).
function dice(seed) {
  let a = seed >>> 0;
  const next = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const upTo = n => Math.floor(next() * n);
  return { upTo, one: list => list[upTo(list.length)], chance: p => next() < p };
}

function batches(work) {
  const KINDS = {
    read: die => ['file_read', { path: path.join(work, `f${die.upTo(6)}.txt`) }],
    missing: die => ['file_read', { path: path.join(work, `none${die.upTo(3)}.txt`) }],
    list: () => ['file_list', { path: work }],
    again: () => ['file_write', { path: path.join(work, 'same.txt'), content: 'same' }],
    cut: () => ['file_read', '{"path": "C:/wor'],
    unknown: () => ['no_such_tool', {}],
    todo: () => ['todo_write', { items: [{ content: 'a', status: 'pending' }] }],
    search: () => ['tool_search', { query: 'read a file' }],
    open: () => ['tool_open', { names: ['file_read'] }],
    wrapped: die => ['tool_invoke_read', { name: 'file_read', arguments: { path: path.join(work, `f${die.upTo(6)}.txt`) } }],
    wrappedTodo: () => ['tool_invoke_read', { name: 'todo_write', arguments: { items: [{ content: 'b', status: 'pending' }] } }],
    handed: () => ['tool_call', { name: 'file_list', arguments: { path: work } }],
    nothing: () => ['file_write', 'null'],
  };
  // One case: one to three batches and then an answer, and what happens after the n-th result.
  function draw(seed, interrupts) {
    const die = dice(seed), ids = die.one(['fresh', 'fresh', 'restart', 'twice', 'none']), looping = die.chance(0.35);
    const batches = Array.from({ length: 1 + die.upTo(3) }, () => Array.from({ length: 1 + die.upTo(looping ? 8 : 6) }, () => looping && die.chance(0.8) ? 'again' : die.one(Object.keys(KINDS))));
    const calls = batches.flat().length;
    let made = 0;
    const frames = batches.map(batch => batch.map((kind, i) => {
      const [name, args] = KINDS[kind](die); made++;
      return { index: i, id: ids === 'fresh' ? 'call_' + made : ids === 'restart' ? 'call_' + i : ids === 'twice' ? 'call_' + (i >> 1) : '', name, args: typeof args === 'string' ? args : JSON.stringify(args) };
    }));
    // Not every service streams: some answer in one piece, and then repeated ids reach the loop as they are.
    return { seed, ids, looping, batches, frames, interrupt: die.one(interrupts), at: 1 + die.upTo(calls), finish: die.one(['length', 'tool_calls']), whole: die.chance(0.4) };
  }
  return { KINDS, draw };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// One case is { seed, theme, wire, kind, loose, config, provider, session, skills, memory, mission, grant, turns, side, acts, answers, patience }.
//   turns: [{ message, bare, steps, refuseSave, picture }]. bare: the message as it is, without the mark in front. picture: red.png comes with the message. refuseSave: the n-th save of the conversation in this turn is refused. A step is what one request gets: { text, thinking, calls: [{ id, name, args }], usage, finish, whole },
//     { status, json, headers }, { html: true }, or { cut: 'before' | 'after' } for a connection that breaks before or after the first word.
//     { after: { helper, asked, over } }: it comes when that helper has asked so often (over: and the run has ended). What helpers in the background say comes at any time else. In args, THE_RUN is the run started last and THE_OTHER another thread (`other`).
//     After the last step comes a closing answer.
//   side: answers for the small requests of the workbench itself (summaries); the last one is repeated.
//   acts: [{ on, n, do, … }]: at the n-th event of that type (or hook, 'hook:beforeModelCall') do something to the thread.
//     'hang' is a write to hang.txt, which returns only after the turn; 'command waits' is the command 'wait for a signal', which ends when it is
//     interrupted. 'compact <mode> <phase>', 'agent_resource <state>' and 'log <kind>' are events as well, and
//     'commands off' is the switch in the settings, and 'the connector is gone' ends its program.
//     'refuse a save' refuses the next save after them: the way to a save whose number nobody knows.
//   answers: what the user says to permissions, questions and plans, in turn; the last one is repeated. 'nothing': he does not answer.
//   patience: so many ms a permission waits before the thread is paused; the user answers only then.
//   folderHeld: another conversation holds the folder when the turn begins, until 'free the folder' or the end.
//   delegation: the steps that the steward hands over with the first message. The helpers [helper silent] never gets an answer, [helper broken] an error.
//   connector: the connector 'lab' is there, played by the recorder: look_up, write_file, run_command, and ask_user, which asks the user something before it answers.
//   brief: what the steward wrote down for the thread, with the resources that it has to use.
//   loose: helpers in the background run beside the turn. Log rows then have no place between two requests.
const MAIN = '[main script]', HELPER = name => `[helper ${name}]`;
const call = (id, name, args) => ({ id, name, args: typeof args === 'string' ? args : JSON.stringify(args) });
const say = (text, more) => ({ text, ...more });
const USAGE = { input: 900, output: 40, cached: 300 };
const overflow = { status: 400, json: { error: { message: "This model's maximum context length is 60000 tokens. However, your messages resulted in 61200 tokens.", type: 'invalid_request_error', code: 'context_length_exceeded' } } };
const busy = (status, headers) => ({ status, headers, json: { error: { message: 'overloaded, try again', type: 'server_error' } } });

const SUMMARY = `## Goal\n${MAIN} Read the big files and report.\n## Decisions\nNone\n## Open\nThe report\n## Current Status\nDone: the files are read. In progress: the report. Blocked: None. Next step: write it.\n## Files\nbig0.txt, big1.txt, big2.txt`;

// Large results, one more round, and then the provider finds it too long.
const tooLong = (w, side) => ({ provider: { contextWindow: 60000 }, turns: [{ steps: [{ calls: [0, 1, 2].map(i => call('b' + i, 'file_read', { path: path.join(w, `big${i}.txt`) })), usage: { input: 2000, output: 30 } }, { calls: [call('b3', 'file_read', { path: path.join(w, 'f3.txt') })] }, { calls: [call('b4', 'file_list', { path: w })] }, overflow, say('It fits now.')] }, { steps: [] }], side: [side] });
const NO_SUMMARY = { status: 400, json: { error: { message: 'no' } } }, AFTER_COMPACTION = [{ on: 'compact forced_400 completed', n: 1, do: 'refuse a save' }];

const THEMES = {
  // The random batches, and an interruption somewhere: another kind with each round of the themes.
  batch(d, w, seed) {
    const drawn = batches(w).draw(seed, [['interjection', 'stop', 'late interjection', 'nothing'][Math.floor(seed / THEME_COUNT) % 4]]);
    return { note: `${drawn.interrupt} after ${drawn.at}`, turns: [{ steps: drawn.frames.map((calls, i) => ({ calls, finish: drawn.finish, whole: drawn.whole, text: i % 2 ? 'I look at it.' : '', usage: USAGE })) }],
      acts: drawn.interrupt === 'nothing' ? [] : [{ on: 'tool_result', n: drawn.at, do: drawn.interrupt === 'stop' ? 'stop' : 'steer', mode: drawn.interrupt === 'interjection' ? 'interrupt' : 'queue' }] };
  },
  // Two addresses; the first one is down for good.
  'two addresses': (d, w) => ({ provider: { second: true }, turns: [{ steps: [say('I read it.', { calls: [call('c1', 'file_read', { path: path.join(w, 'f1.txt') })], usage: USAGE }), say('Read.', { usage: USAGE })] }], down: '/a/', downStatus: d.one([502, 503]) }),
  'busy service': d => ({ turns: [{ steps: [busy(429, { 'retry-after': '2' }), busy(503), d.one([busy(429), { cut: 'before' }]), say('Here it is.', { usage: USAGE })] }] }),
  'both addresses are busy': (d, w) => ({ provider: { second: true }, turns: [{ steps: [busy(503), { calls: [call('c1', 'file_list', { path: w })], usage: USAGE }, { cut: 'before' }, busy(502), busy(503), busy(502)] }], down: '/a/', downStatus: 502 }),
  'broken before the first word': (d, w) => ({ turns: [{ steps: [{ calls: [call('c1', 'file_list', { path: w })], usage: USAGE }, { cut: 'before' }, say('Here it is.')] }] }),
  'broken after the first word': () => ({ turns: [{ steps: [{ thinking: 'Let me see.', text: 'The answer begins', cut: 'after' }] }] }),
  'no tools here': () => ({ turns: [{ steps: [{ status: 400, json: { error: { message: 'This model does not support tools.', type: 'invalid_request_error' } } }, say('I answer without tools.', { usage: USAGE })] }, { steps: [] }] }),
  // Too long at once and after large results; the summary works or fails.
  'too long': (d, w) => ({ provider: { contextWindow: 60000 }, turns: [{ steps: [{ calls: [0, 1, 2].map(i => call('b' + i, 'file_read', { path: path.join(w, `big${i}.txt`) })), usage: { input: 2000, output: 30 } }, { calls: [call('b3', 'file_read', { path: path.join(w, 'f3.txt') })], usage: { input: 30000, output: 30 } }, { calls: [call('b4', 'file_list', { path: w })], usage: { input: 31000, output: 30 } }, overflow, say('It fits now.', { usage: { input: 9000, output: 12 } })] }, { steps: [say('Still here.', { usage: USAGE })] }],
    side: [say(SUMMARY)] }),
  'too long, no summary': (d, w) => ({ provider: { contextWindow: 60000 }, turns: [{ steps: [{ calls: [0, 1, 2].map(i => call('b' + i, 'file_read', { path: path.join(w, `big${i}.txt`) })), usage: { input: 2000, output: 30 } }, { calls: [call('b3', 'file_read', { path: path.join(w, 'f3.txt') })] }, { calls: [call('b4', 'file_list', { path: w })] }, overflow, say('It fits now.')] }], side: [{ status: 400, json: { error: { message: 'no' } } }] }),
  'compaction by itself': (d, w) => ({ provider: { contextWindow: 24000 }, turns: [{ steps: [0, 1, 2].map(i => ({ calls: [call('b' + i, 'file_read', { path: path.join(w, `big${i}.txt`) })], usage: { input: 9000 + i * 6500, output: 30 } })) }, { steps: [say('Still here.', { usage: USAGE })] }],
    side: [say(SUMMARY)] }),
  // Close to the limit, with nothing to leave out and no summary: a line that breaks then is not tried again with the same large request.
  'broken when nearly full': (d, w) => ({ provider: { contextWindow: 60000 }, turns: [{ steps: [{ calls: [call('b1', 'file_read', { path: path.join(w, 'f1.txt') })], usage: { input: 56000, output: 30 } }, { cut: 'before' }, say('Here it is.')] }, { steps: [] }], side: [NO_SUMMARY] }),
  // Permissions: allowed, refused, changed; the mode changes while the question stands; a rule and a grant.
  permissions: (d, w) => ({ config: { permissionMode: 'default', toolAllowRules: { file_edit: 'allow' } }, turns: [{ steps: [{ calls: [1, 2, 3].map(i => call('p' + i, 'file_write', { path: path.join(w, `new${i}.txt`), content: 'text ' + i })), usage: USAGE },
    { calls: [call('p4', 'file_edit', { path: path.join(w, 'new1.txt'), oldText: 'text', newText: 'word' }), call('p5', 'file_write', { path: '../outside.txt', content: 'x' })] }] }], answers: d.one([['allow', 'deny', 'change'], ['change', 'allow', 'deny']]) }),
  'mode changes': (d, w) => ({ config: { permissionMode: d.one(['default', 'bypass']) }, turns: [{ steps: [{ calls: [1, 2, 3].map(i => call('p' + i, 'file_write', { path: path.join(w, `new${i}.txt`), content: 'text ' + i })) }] }], answers: ['allow'], acts: [{ on: 'tool_result', n: 1, do: 'mode', mode: d.one(['acceptEdits', 'plan', 'bypass']) }] }),
  'a grant is used up': (d, w) => ({ config: { permissionMode: 'default' }, grant: { tool: 'file_write', uses: 1 }, turns: [{ steps: [{ calls: [1, 2].map(i => call('g' + i, 'file_write', { path: path.join(w, `new${i}.txt`), content: 'text ' + i })) }] }], answers: ['deny'] }),
  question: d => ({ turns: [{ steps: [{ text: 'One question first.', calls: [call('q1', 'request_user_input', { questions: [{ id: 'colour', header: 'Colour', question: 'Which colour?', options: [{ id: 'r', label: 'Red', description: 'warm' }, { id: 'b', label: 'Blue', description: 'cold' }] }] })] }, { calls: [call('q2', 'request_user_input', { questions: [] })] }] }], answers: [d.upTo(2)] }),
  plan: (d, w) => ({ config: { permissionMode: 'plan' }, turns: [{ steps: [{ calls: [call('l0', 'file_read', { path: path.join(w, 'f1.txt') })] }, say('PLAN:\n1. Read the file.\n2. Write new2.txt.'), { calls: [call('l2', 'file_write', { path: path.join(w, 'new2.txt'), content: 'planned' })] }] }], answers: [d.one(['approve', 'approve with a note'])] }),
  'a plan is refused': (d, w) => ({ config: { permissionMode: 'plan' }, turns: [{ steps: [{ calls: [call('l1', 'file_write', { path: path.join(w, 'new1.txt'), content: 'early' })] }, say('PLAN:\n1. Write new2.txt.')] }, { steps: [say('PLAN:\n1. Another way.')] }], answers: ['reject', 'approve'] }),
  // Helpers: waited for, in the background, and every way to be refused.
  helpers: (d, w) => ({ turns: [{ steps: [{ calls: [call('h1', 'orchestrate_agents', { nodes: [{ id: 'one', task: HELPER('one') + ' Read f1.txt.', toolTier: 'read' }, { id: 'two', task: HELPER('two') + ' Read f2.txt.', toolTier: 'read', dependsOn: ['one'] }] })] },
    { calls: [call('h2', 'orchestrate_agents', { nodes: [] }), call('h3', 'orchestrate_agents', { action: 'dance' }), call('h4', 'orchestrate_agents', { action: 'stop', runId: 'run_none' }), call('h5', 'agent_result', { runId: 'run_none', nodeId: 'one' }), call('h6', 'send_to_agent', { action: 'list' }), call('h7', 'send_to_agent', { targetSessionId: 'self', message: 'x' }), call('h8', 'orchestrate_agents', { action: 'retry_node', runId: 'run_none', nodeId: 'one', expectedAttempt: 1 })] },
    { calls: [call('h9', 'orchestrate_agents', { task: HELPER('three') + ' One more.', toolTier: 'read' })] }] }], config: { subagentMaxPerTurn: 2 } }),
  'helpers in the background': () => ({ loose: true, turns: [{ steps: [{ calls: [call('h1', 'orchestrate_agents', { background: true, nodes: [{ id: 'one', task: HELPER('one') + ' Read f1.txt.', toolTier: 'read' }] })] }, { after: { helper: 'one', asked: 2, over: true }, calls: [call('h2', 'wait_agents', {})] }] }] }),
  // A run in the background that is stopped, asked for by hand and started again. Only one in a thread: the clock stands still here, and nobody could say which
  // of two was the last. Then mail, and the old way to start a helper.
  'helpers by hand': (d, w) => ({ loose: true, turns: [{ steps: [{ calls: [call('h1', 'orchestrate_agents', { background: true, nodes: [{ id: 'one', task: HELPER('silent') + ' Wait.', toolTier: 'read' }] })] },
    { after: { helper: 'silent' }, calls: [call('h2', 'orchestrate_agents', { action: 'stop', runId: 'THE_RUN' })] },
    { calls: [call('h3', 'orchestrate_agents', { action: 'stop', runId: 'THE_RUN' }), call('h4', 'orchestrate_agents', { action: 'resume', runId: 'THE_RUN' }), call('h5', 'orchestrate_agents', { action: d.one(['merge', 'discard']), runId: 'THE_RUN', nodeId: 'one' }), call('h6', 'send_to_agent', { action: 'list', runId: 'THE_RUN' }),
      call('h7', 'send_to_agent', { action: 'status', runId: 'THE_RUN', messageId: 'msg-1' }), call('h8', 'send_to_agent', { runId: 'THE_RUN', targetNodeKey: 'one', message: 'Hello.' }), call('h9', 'agent_result', { runId: 'THE_RUN', nodeId: 'one' }), call('h10', 'orchestrate_agents', { action: 'stop' })] }] }] }),
  'a helper is tried again': (d, w) => ({ loose: true, turns: [{ steps: [{ calls: [call('h1', 'orchestrate_agents', { nodes: [{ id: 'one', task: HELPER('broken') + ' Read f1.txt.', toolTier: 'read' }] })] },
    { calls: [call('h4', 'orchestrate_agents', { action: 'retry_node', runId: 'THE_RUN', nodeId: 'one', expectedAttempt: 1 })] },
    { after: { helper: 'broken', asked: 2, over: true }, calls: [call('h5', 'wait_agents', {}), call('h6', 'orchestrate_agents', { action: 'retry_node', runId: 'THE_RUN', nodeId: 'one', expectedAttempt: 1 }), call('h7', 'orchestrate_agents', { action: 'retry_node', runId: 'THE_RUN', nodeId: 'one', expectedAttempt: 0 })] }] }] }),
  // What helpers may do depends on the plan: before the approval nothing, afterwards everything.
  'helpers after a plan': (d, w) => ({ config: { permissionMode: 'plan' }, answers: ['approve'], turns: [{ steps: [say('PLAN:\n1. One helper writes a file.'), { calls: [call('h1', 'orchestrate_agents', { task: HELPER('writer') + ' Write the file.', toolTier: 'edit' })] }, { calls: [call('h2', 'file_read', { path: path.join(w, 'by-writer.txt') })] },
    { calls: [call('h3', 'orchestrate_agents', { action: 'retry_node', runId: 'run_none', nodeId: 'one', expectedAttempt: 1 }), call('h4', 'orchestrate_agents', { action: 'resume', runId: 'run_none' }), call('h5', 'orchestrate_agents', { action: 'merge', runId: 'run_none', nodeId: 'one' })] }] }] }),
  // The thread has to use a connector and has not. A helper of another turn may have: its results arrive with the message that takes the work up again, and nobody is told to do it twice.
  'results of an earlier helper': () => ({ loose: true, openedBy: 'steward', connector: true, brief: { requiredMcpServers: ['lab'] }, turns: [{ steps: [] }, { steps: [{ calls: [call('h1', 'orchestrate_agents', { background: true, nodes: [{ id: 'one', task: HELPER('one') + ' Read f1.txt.', toolTier: 'read' }] })] }, { after: { helper: 'one', asked: 2, over: true }, text: 'It is on its way.' }] }, { message: '补做', bare: true, steps: [] }] }),
  'mail to another thread': () => ({ other: true, turns: [{ steps: [{ calls: [call('h2', 'spawn_agent', { prompt: HELPER('four') + ' The old way.', toolTier: 'read' }), call('h3', 'spawn_agent', {})] }, { calls: [call('i1', 'send_to_agent', { targetSessionId: 'THE_OTHER', message: 'Look at f1.txt, please.' }), call('i2', 'send_to_agent', { targetSessionId: 'THE_OTHER', message: ' ' }), call('i3', 'send_to_agent', { targetSessionId: 'sess_none', message: 'x' }),
    call('i4', 'send_to_agent', { action: 'status', targetSessionId: 'THE_OTHER', messageId: 'msg-1' })] }, { calls: Array.from({ length: 9 }, (_, i) => call('j' + i, 'send_to_agent', { targetSessionId: 'THE_OTHER', message: 'Number ' + i })) }] }] }),
  'handed over by the steward': d => ({ openedBy: 'steward', delegation: { context: 'Two steps.', nodes: [{ id: 'step-1', task: HELPER(d.one(['one', 'broken'])) + ' Read f1.txt.', toolTier: 'read', dependsOn: [], maxRetries: 0 }, { id: 'step-2', task: HELPER('two') + ' Read f2.txt.', toolTier: 'read', dependsOn: ['step-1'], maxRetries: 0 }] },
    turns: [{ steps: [{ calls: [call('d1', 'orchestrate_agents', { task: HELPER('three') + ' More.', toolTier: 'read' }), call('d2', 'file_write', { path: 'new1.txt', content: 'x' }), call('d3', 'orchestrate_agents', { action: 'retry_node', runId: 'run_none', nodeId: 'step-1', expectedAttempt: 1 })] }] }, { steps: [] }] }),
  // Another conversation holds the folder: the call waits until it is free, until the user says something or until Stop.
  'the folder is taken': (d, w) => ({ folderHeld: true, turns: [{ steps: [{ calls: [call('e1', 'file_write', { path: path.join(w, 'new1.txt'), content: 'text' }), call('e2', 'file_list', { path: w })] }] }], acts: [{ on: 'agent_resource waiting', n: 1, ...d.one([{ do: 'free the folder' }, { do: 'steer', mode: 'interrupt' }, { do: 'stop' }]) }] }),
  // A command that runs until it is interrupted, and one that its time budget has ended.
  'a command is interrupted': (d, w, seed) => ({ config: { runtimeToolTimeBudgetV1: true, toolByteBudgetShadowBytesV1: 5 }, turns: [{ steps: [{ calls: [call('c1', 'powershell_run', { command: 'wait for the budget' }), call('c2', 'powershell_run', { command: 'wait for a signal' }), call('c3', 'file_read', { path: path.join(w, 'f1.txt') })] }] }],
    acts: [{ on: 'command waits', n: 1, ...(Math.floor(seed / THEME_COUNT) % 2 ? { do: 'stop' } : { do: 'steer', mode: 'interrupt' }) }] }),
  // While a call waits for the folder the user makes the mode stricter: then it does not run on the strength of what was judged before.
  'stricter while a call waits': (d, w) => ({ folderHeld: true, config: { permissionMode: d.one(['bypass', 'acceptEdits']) }, turns: [{ steps: [{ calls: [call('e1', 'file_write', { path: path.join(w, 'new1.txt'), content: 'text' }), call('e2', 'file_read', { path: path.join(w, 'f1.txt') })] }] }],
    acts: [{ on: 'agent_resource waiting', n: 1, do: 'mode', mode: d.one(['plan', 'default']) }, { on: 'agent_resource waiting', n: 1, do: 'free the folder' }] }),
  'a tool is switched off': (d, w) => ({ turns: [{ steps: [{ calls: [call('s1', 'file_list', { path: w }), call('s2', 'powershell_run', { command: 'wait for the budget' })] }, { calls: [call('s3', 'tool_invoke_exec', { name: 'powershell_run', arguments: { command: 'Write-Output 1' } })] }] }], acts: [{ on: 'tool_result', n: 1, do: 'commands off' }] }),
  // A connector: a read, a write that can be undone, one without a full path, a command that would make an Office file, the way around through tool_invoke_*. Then its program ends.
  'a connector': (d, w) => ({ connector: true, config: { permissionMode: d.one(['default', 'bypass', 'auto']), toolLoadingMode: 'full' }, turns: [{ steps: [
    { calls: [call('c1', 'lab__look_up', { word: 'one' }), call('c2', 'lab__write_file', { path: path.join(w, 'f1.txt'), content: 'from the connector' }), call('c3', 'lab__write_file', { path: 'new2.txt', content: 'x' }), call('c4', 'lab__run_command', { command: 'python -c "import docx; docx.Document().save(\'a.docx\')"' })], usage: USAGE },
    { calls: [call('c5', 'tool_invoke_read', { name: 'lab__look_up', arguments: { word: 'two' } }), call('c6', 'lab__run_command', { command: 'dir' })] }, { calls: [call('c7', 'lab__look_up', { word: 'three' })] }] }], answers: ['allow', d.one(['deny', 'allow'])], acts: [{ on: 'tool_result', n: 6, do: 'the connector is gone' }] }),
  // It asks the user in the middle of a call. The folder is free meanwhile, and is taken again for the rest of the call.
  'a connector asks': (d, w, seed) => { const way = Math.floor(seed / THEME_COUNT) % 4; return { connector: true, ...(way % 2 ? { openedBy: 'user' } : {}), config: { toolLoadingMode: 'full' }, turns: [{ steps: [{ calls: [call('q1', 'lab__ask_user', { about: 'colour' }), call('q2', 'lab__write_file', { path: path.join(w, 'new1.txt'), content: 'after' })] }] }], answers: [way === 3 ? 'nothing' : d.upTo(2)],
    acts: way === 1 ? [{ on: 'ask_user', n: 1, do: 'mode', mode: 'plan' }] : way === 3 ? [{ on: 'ask_user', n: 1, do: 'stop' }] : [] }; },
  // More than the 400 rows that the statistics of one turn may have.
  'many small calls': (d, w) => ({ turns: [{ steps: Array.from({ length: 13 }, (_, r) => ({ calls: Array.from({ length: 32 }, (_, i) => call(`v${r}_${i}`, 'file_read', { path: path.join(w, `none${r}_${i}.txt`) })), usage: USAGE })) }] }),
  // What the layers of the prompt come from changes while the turn runs.
  'a skill is switched off': (d, w) => ({ skills: ['diff-skill'], turns: [{ steps: [{ calls: [call('s1', 'file_read', { path: path.join(w, 'f1.txt') })] }, { calls: [call('s2', 'skill_read', { id: 'diff-skill' })] }] }, { steps: [] }], acts: [{ on: 'hook:beforeModelCall', n: 1 + d.upTo(2), do: 'skills off' }] }),
  'a memory changes': (d, w) => ({ memory: true, turns: [{ steps: [{ calls: [call('m1', 'file_read', { path: path.join(w, 'f1.txt') })] }, { calls: [call('m2', 'file_list', { path: w })] }] }, { steps: [] }], acts: [{ on: 'tool_result', n: 1, do: d.one(['memory changes', 'memories off']) }] }),
  // Notes that the model keeps for itself, notes that a summary leaves behind, long arguments: they come back in the next requests.
  'notes and a scratchpad': (d, w) => ({ ...tooLong(w, say(SUMMARY)), config: { actionArgumentModelViewV1: d.chance(0.5), runtimeSessionNotesV1: true, runtimeSessionNotesInjectV1: true },
    turns: [{ steps: [{ calls: [call('n1', 'scratchpad_write', { key: 'plan', text: 'First the big files.' }), call('n2', 'file_write', { path: path.join(w, 'long.txt'), content: 'a long line\n'.repeat(80) })] }, ...tooLong(w).turns[0].steps] }, { steps: [{ calls: [call('n3', 'scratchpad_write', { key: 'plan', text: 'Now the report.' })] }] }, { steps: [] }] }),
  // A model that sees: a picture of the user, one that a tool gives back, and a message without any.
  'a picture': (d, w) => ({ provider: { vision: true }, turns: [{ picture: true, steps: [{ calls: [call('p1', 'file_read', { path: path.join(w, 'red.png') })] }, { calls: [call('p2', 'file_read', { path: path.join(w, 'f1.txt') })] }] }, { steps: [] }] }),
  // The message of the user is saved first; without that there is no turn. What a later refusal does differs from save to save.
  'the first save is refused': () => ({ turns: [{ refuseSave: 1, steps: [] }, { steps: [] }] }),
  'a later save is refused': (d, w, seed) => ({ turns: [{ refuseSave: 2 + Math.floor(seed / THEME_COUNT) % 5, steps: [{ calls: [call('r1', 'file_read', { path: path.join(w, 'f1.txt') })] }, { calls: [call('r2', 'file_list', { path: w })] }] }, { steps: [] }] }),
  // After a forced compaction (with a summary and without) the refusal is ignored: the answer matters more.
  'refused after a summary': (d, w) => ({ ...tooLong(w, say(SUMMARY)), acts: AFTER_COMPACTION }),
  'refused after a small compaction': (d, w) => ({ ...tooLong(w, NO_SUMMARY), acts: AFTER_COMPACTION }),
  // In plan mode each save ends the turn: the one before the question, the one after the approval, the one after refused calls.
  'refused around a plan': (d, w) => ({ config: { permissionMode: 'plan' }, answers: ['approve'], turns: [{ refuseSave: 2, steps: [say('PLAN:\n1. Write new1.txt.')] }, { refuseSave: 3, steps: [say('PLAN:\n1. Write new2.txt.')] },
    { refuseSave: 2, steps: [{ calls: [call('z1', 'file_write', { path: path.join(w, 'new3.txt'), content: 'early' })] }] }, { steps: [] }] }),
  // The thread goes on by itself, nobody answers, and it pauses: that save is not waited for, and its refusal must not reach anybody.
  'refused in a pause': (d, w) => ({ patience: 1, config: { permissionMode: 'default', autonomyPauseOnTimeout: true }, mission: { autoMode: 'until-done', budget: { maxAutoTurns: 1 } }, acts: [{ on: 'log permission_paused', n: 1, do: 'refuse a save' }],
    turns: [{ steps: [say('The first part is done.'), { calls: [call('j1', 'file_write', { path: path.join(w, 'new1.txt'), content: 'text' })] }] }] }),
  privacy: (d, w) => ({ windowsOnly: true, config: { privacyModeV1: 'basic', credentialEncryptionV1: true }, turns: [{ message: 'Ask kim.lee@example.com about it.', steps: [{ calls: [call('v1', 'file_read', { path: path.join(w, 'secret.txt') })] }, say('I read it.')] }] }),
  steward: () => ({ kind: 'steward', turns: [{ steps: [{ calls: [call('w1', 'steward_self_status', {}), call('w2', 'steward_missions', {}), call('w3', 'file_list', { path: '.' })], usage: USAGE }, { calls: [call('w4', 'no_such_tool', {})] }, say('All is quiet.', { usage: USAGE })] }, { steps: [] }] }),
  'a limit is reached': (d, w, seed) => ({ config: Math.floor(seed / THEME_COUNT) % 2 ? { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 1000 } : { openaiMaxToolIterations: 2 }, turns: [{ steps: [1, 2, 3].map(i => ({ calls: [call('n' + i, 'file_read', { path: path.join(w, `f${i}.txt`) })], usage: USAGE })) }] }),
  // How an answer can end.
  'cut and empty answers': d => ({ turns: [{ steps: [d.one([say('Half of', { finish: 'length' }), say('', {}), { html: true }, say('', { finish: 'content_filter' })])] }, { steps: [say('', { thinking: 'I say nothing.' })] }] }),
  'a long search for a tool': (d, w) => ({ turns: [{ steps: [{ calls: [call('t1', 'tool_search', { query: 'zip archive' })] }, { calls: [call('t2', 'tool_load', { tools: ['archive_zip'] })] }, { calls: [call('t3', 'tool_invoke_read', { name: 'file_list', arguments: { path: w } })] },
    ...Array.from({ length: 13 }, (_, i) => ({ calls: [call('t' + (i + 4), 'file_read', { path: path.join(w, `f${i % 6}.txt`), offset: i + 1 })], usage: USAGE })), { calls: [call('t30', 'list_tools', {})] }] }] }),
  'a loop': (d, w) => ({ turns: [{ steps: [{ calls: Array.from({ length: 8 }, (_, i) => call('o' + i, 'file_write', { path: path.join(w, 'same.txt'), content: 'same' })) }, { calls: Array.from({ length: 7 }, (_, i) => call('u' + i, 'file_write', { path: path.join(w, 'same.txt'), content: 'same' })) }] }] }),
  // A tool that hangs, and the user presses Stop.
  'a hanging tool': (d, w) => ({ turns: [{ steps: [{ calls: [call('k1', 'file_read', { path: path.join(w, 'f1.txt') }), call('k2', 'file_write', { path: path.join(w, 'hang.txt'), content: 'x' }), call('k3', 'file_list', { path: w })] }] }, { steps: [] }], acts: [{ on: 'hang', n: 1, do: 'stop' }] }),
  'the task list': d => ({ mission: true, turns: [{ steps: [{ calls: [call('y1', 'todo_write', { items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }] }), call('y2', 'mission_update', { milestones: [{ id: 'm1', title: 'First', status: 'done' }] })] }, { calls: [call('y3', 'todo_write', { items: [{ content: 'a', status: 'completed' }] })] }] }], acts: d.chance(0.5) ? [{ on: 'assistant_delta', n: 1, do: 'steer', mode: 'queue' }] : [] }),
  // The question whether everything is done is answered with the one word that the user does not see; the same list of steps twice, and a task that is not there.
  'nothing was missing': (d, w) => ({ config: { metaToolHintsV1: true }, turns: [{ steps: [{ calls: [call('y1', 'file_write', { path: path.join(w, 'new1.txt'), content: 'text' }), call('y2', 'todo_write', { items: [{ content: 'a', status: 'pending' }] }), call('y3', 'todo_write', { items: [{ content: 'a', status: 'pending' }] }), call('y4', 'mission_update', { milestones: [{ id: 'm1', status: 'done' }] }), call('y5', 'todo_write', {})] },
    say('The report is written.', { usage: USAGE }), say(d.one(['自检通过。', '自检通过', '自检通过。 And one more thing.']), { usage: USAGE })] }] }),
  'another model and back': (d, w) => ({ turns: [{ steps: [{ thinking: 'Hm.', text: 'First.', calls: [call('x1', 'file_read', { path: path.join(w, 'f1.txt') })], usage: USAGE }] }, { model: 'other-model', steps: [{ calls: [call('x1', 'file_read', { path: path.join(w, 'f2.txt') })] }] }, { model: 'first', steps: [] }] }),
};
const THEME_NAMES = Object.keys(THEMES), THEME_COUNT = THEME_NAMES.length;
const themeOf = seed => THEME_NAMES[(seed - 1) % THEME_COUNT];

function drawTurn(seed, work) {
  const theme = themeOf(seed), d = dice(seed * 7919), round = Math.floor((seed - 1) / THEME_COUNT);
  const common = { wire: ['chat', 'responses', 'anthropic'][((seed - 1) % THEME_COUNT + round) % 3], locale: d.one(['zh-CN', 'en-US']), tail: d.chance(0.5), full: d.chance(0.3), thread: d.one(['user', 'user', 'steward']), summary: d.chance(0.5) };
  const drawn = THEMES[theme](d, work, seed);
  return { seed, theme, wire: common.wire, openedBy: common.thread, kind: 'thread', acts: [], answers: ['allow'], side: [say('no')], session: {}, ...drawn,
    config: { locale: common.locale, runtimeVolatileTailLayoutV1: common.tail, toolLoadingMode: common.full ? 'full' : 'auto', permissionMode: 'bypass', ...(drawn.config || {}) }, provider: { contextWindow: 200000, ...(drawn.provider || {}) } };
}
const aboutTurn = drawn => `case ${drawn.seed} "${drawn.theme}"${drawn.note ? ` (${drawn.note})` : ''}, ${drawn.wire}, ${drawn.kind === 'steward' ? 'the steward' : 'thread opened by the ' + drawn.openedBy}, ${drawn.config.permissionMode}, ${drawn.config.locale}, ${drawn.config.toolLoadingMode} tools, prompt ${drawn.config.runtimeVolatileTailLayoutV1 ? 'at the end' : 'at the start'}`;

module.exports = { dice, batches, MAIN, THEME_NAMES, themeOf, drawTurn, aboutTurn };
