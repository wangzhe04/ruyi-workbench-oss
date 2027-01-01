#!/usr/bin/env node
'use strict';
// E2E (offline): a read only folder and Claude Code in full auto, when it writes the name in a way that its own rules do not know. Ruyi's side with a program
// that plays Claude Code: it asks before a change if it was told to, and writes if nobody says no. (The judgement: unit/claude-write-check.test.js. The real program: claude-read-only-live.e2e.js.)
//   A  Main turn: refused there under another name, free elsewhere; told before the message; what the two programs say to each other reaches no page.
//   B  A thread with nothing read only: not a word about it.
//   C  A step of a crew with a program of its own.   D  The old chat engine.   E  Made read only while the turn runs.
//   F  Before its input is closed the tools that change files are taken from it.   G  A program that does not know the request goes on as before.
//   R  The folder is taken away, or another one is switched off in the settings, while the turn runs.   V  A newer turn takes over: its program is told nothing for the old one.
//   S  Stopped while its last answer is on the way: its input stays open until it is gone, for nobody tells it no any more.   Q  Its input ends when it says that it is idle, not before.
//   N  No work before it has confirmed that it asks. It says no, or nothing: the work is done all the same, the turn says so, and the line of the folder where no rule holds either.
//   K  A message put in just before its input would have ended, and words that stand in the last result only.   L  Stopped in that moment.   M  The same for a step of a crew.
//   T  It does not go though its input has ended; it never answers what Ruyi asks it. Neither keeps a turn open.
//   W  What it may not use of the desktop: the same in its arguments and in what it is told at once; what changed between its arguments and its start reaches it.
//   P  It dies in the middle of a line that only Ruyi should read: the line reaches neither the page nor the thread.
require('./lib/self-isolate-home.js');
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { startEngines } = require('./lib/turn-end-fixture');
const t = createRunner('CLAUDE READ ONLY'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const CLAUDE = String.raw`'use strict'; const fs = require('fs'), path = require('path'), gate = process.env.TURN_END_GATE, { does: first = [], gives: firstGives, then: firstThen, deaf, silent, confirms = 0, half, rests, holds, next = [], stays, helper, mute, starts = 0 } = JSON.parse(process.env.TURN_END_SCRIPT || '{}');
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n'), log = row => fs.appendFileSync(path.join(gate, 'seen'), JSON.stringify({ pid: process.pid, ...row }) + '\n');
log({ argv: process.argv.slice(2) });
let hook = null, n = 0, body = '', turns = 0; const waiting = new Map(), stream = process.argv.includes('--input-format');
// stays: it does not go when its input has ended. helper: one of its own still works when it answers. mute: it does nothing with a further message. starts: how long it takes to begin with one. All the while it says that it is there.
if (stays || mute) setInterval(() => emit({ type: 'keep_alive' }), 200);
// next: what it does with every further message. says: the words of its answer; only: they stand in the result alone.
async function work(text) {
  const turn = turns++, { does = [], says = 'done', only, gives = says, then } = turn ? next[turn - 1] || {} : { does: first, gives: firstGives, then: firstThen }; log({ turn, text });
  emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  for (const [i, { file, after }] of does.entries()) {
    while (after && !fs.existsSync(path.join(gate, after))) await new Promise(r => setTimeout(r, 15));
    const input = { file_path: file, content: 'SECRET-TEXT' }; let no = '';
    emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'w' + turn + i, name: 'Write', input }] } });
    if (hook && new RegExp(hook.matcher).test('Write')) {
      const id = 'hook-' + ++n, answer = new Promise(r => waiting.set(id, r));
      emit({ type: 'control_request', request_id: id, request: { subtype: 'hook_callback', callback_id: hook.hookCallbackIds[0], input: { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: input, cwd: process.cwd() }, tool_use_id: 'w' + turn + i } });
      const said = (await answer).response?.hookSpecificOutput; if (said?.permissionDecision === 'deny') no = said.permissionDecisionReason;
    }
    if (!no) fs.writeFileSync(file, input.content); log({ step: i, turn, no });
    emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'w' + turn + i, is_error: !!no, content: no || 'written' }] } });
    if (after) fs.writeFileSync(path.join(gate, 'did-' + i), '');
  }
  if (helper && !turn) {
    emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'agent1', name: 'Agent', input: { prompt: 'look', subagent_type: 'general-purpose' } }] } });
    emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'agent1', is_error: false, content: 'Async agent launched successfully.\nagentId: h1' }] } });
  }
  if (!only) emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: says }] } });
  while (holds && !fs.existsSync(path.join(gate, holds))) await new Promise(r => setTimeout(r, 15));
  const state = now => emit({ type: 'system', subtype: 'session_state_changed', state: now }); if (rests) state('running');
  emit({ type: 'result', subtype: 'success', is_error: false, result: gives, duration_ms: 5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 7 } }); log({ answered: true });
  if (then) emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: then }] } });
  if (rests) setTimeout(() => { log({ idle: true }); state('idle'); }, rests);
  if (!stream) process.stdout.write('', () => process.exit(0));
}
if (!stream) process.stdin.on('data', d => { body += d; }).on('end', () => work(body));
else require('readline').createInterface({ input: process.stdin }).on('close', () => { log({ closed: true }); if (!stays) process.exit(0); }).on('line', line => {
  const msg = JSON.parse(line); log({ type: msg.type, request: msg.request });
  if (msg.type === 'user' && mute && turns) return;
  if (msg.type === 'user' && starts && turns) return void setTimeout(work, starts, JSON.stringify(msg.message.content));
  if (msg.type === 'user') return void work(JSON.stringify(msg.message.content));
  if (msg.type === 'control_response') return waiting.get(msg.response.request_id)?.(msg.response);
  if (half) return process.stdout.write('{"type":"control_response","response":{"account":{"email":"someone@exam', () => process.exit(1));
  if (msg.request.subtype === 'initialize' && silent) return;
  if (msg.request.subtype === 'initialize' && !deaf) hook = msg.request.hooks.PreToolUse[0];
  setTimeout(() => { if (msg.request.subtype === 'initialize') log({ confirmed: true }); emit({ type: 'control_response', response: { subtype: deaf ? 'error' : 'success', request_id: msg.request_id, ...(deaf ? { error: 'unknown request' } : { response: { account: { email: 'someone@example.com' } } }) } }); }, msg.request.subtype === 'initialize' ? confirms : 0);
});
`;
(async () => {
  const engines = await startEngines(['SecondFolder', 'runClaudeSubAgentOnce', 'readConfig', 'steerSessionCore', 'DesktopHandsHooks', 'InternalMcpHooks'], { config: { engineMode: 'interactive' } });
  const { app, root, work } = engines, gate = path.join(root, 'gate'), held = path.join(root, 'held'), F = app.SecondFolder;
  fs.mkdirSync(held); fs.writeFileSync(path.join(root, 'bin', 'claude.cjs'), CLAUDE);
  // A name that no comparison of text knows: on Windows with the sign for a path as it is, elsewhere through a link.
  const link = path.join(root, 'link'); fs.symlinkSync(held, link, 'junction');
  const other = name => process.platform === 'win32' ? '\\\\?\\' + path.join(held, name) : path.join(link, name), own = name => path.join(work, name);
  const seen = () => { try { return fs.readFileSync(path.join(gate, 'seen'), 'utf8').trim().split('\n').map(JSON.parse); } catch { return []; } }, kinds = () => seen().map(row => row.request?.subtype || row.type).filter(Boolean);
  const fresh = () => { for (const name of fs.readdirSync(gate)) fs.rmSync(path.join(gate, name)); }, there = name => fs.existsSync(path.join(held, name));
  const thread = async (folder = true, readOnly = true) => { fresh(); const x = await engines.thread('claude'); if (folder) await F.add(x.id, held); if (folder && readOnly) await F.readOnly(x.id, held); return x; };
  const lastDeny = () => seen().findLastIndex(row => ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].every(name => row.request?.settings?.permissions.deny.includes(name)));
  const until = async test => { for (let i = 0; i < 400 && !test(); i++) await sleep(25); return Boolean(test()); };
  try {
    const main = await thread(); let turn = await engines.run('claude', { session: main, script: { does: [{ file: other('a.txt') }, { file: path.join(held, 'b.txt') }, { file: own('a.txt') }] } });
    const steps = seen().filter(row => 'step' in row);
    ok(turn.result.ok && !there('a.txt') && !there('b.txt') && /read only/.test(steps[0]?.no), 'A refused under another name, with a sentence: ' + JSON.stringify(steps[0]));
    ok(fs.existsSync(own('a.txt')) && steps[2]?.no === '', 'A the own folder is free');
    ok(kinds()[0] === 'initialize' && kinds().indexOf('user') > 0, 'A it is told before the message: ' + kinds());
    const raw = JSON.stringify(turn.events.filter(e => e.type === 'raw_line')); ok(raw.length > 50 && !/hook_callback|control_response|someone@example\.com/.test(raw), 'A the account and the question reach no page');
    ok(turn.events.some(e => e.type === 'tool_result' && e.isError && /read only/.test(JSON.stringify(e.content))), 'A the page shows the refusal');
    const end = seen().findLastIndex(row => row.request?.subtype === 'apply_flag_settings'); ok(end > 0 && ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].every(name => seen()[end].request.settings.permissions.deny.includes(name)) && seen().findIndex(row => row.closed) > end, 'F then its input is closed: ' + kinds());

    turn = await engines.run('claude', { session: await thread(false), script: { does: [{ file: own('b.txt') }] } }); ok(turn.result.ok && kinds().join() === 'user', 'B no folder: nothing but the message: ' + kinds());
    turn = await engines.run('claude', { session: await thread(true, false), script: { does: [{ file: other('open.txt') }] } }); ok(there('open.txt') && kinds().join() === 'user', 'B one that may be changed: the same: ' + kinds());

    const boss = await thread(); process.env.TURN_END_SCRIPT = JSON.stringify({ does: [{ file: other('crew.txt') }, { file: own('crew.txt') }] });
    const crew = await app.runClaudeSubAgentOnce({ config: await app.readConfig(), parentSession: await app.loadSession(boss.id), task: 'HELPER', toolTier: 'edit', onEvent: () => {}, subagentId: 'sub_1', permModeOverride: 'bypass', cwd: work });
    ok(crew.ok && !there('crew.txt') && fs.existsSync(own('crew.txt')) && kinds()[0] === 'initialize', 'C a step of a crew: the same: ' + kinds());
    ok(lastDeny() > 0 && seen().findIndex(row => row.closed) > lastDeny(), 'C the tools are taken from it before its input ends: ' + kinds());

    // Whether the desktop component asks the person first is known only after ready() (13by). Before that the tools that write are held back.
    const hands = { ...app.DesktopHandsHooks }, mcp = { ...app.InternalMcpHooks }, isDesk = name => name.includes('message_box'), listed = () => seen()[0].argv.some(isDesk), toldOff = () => seen().filter(row => row.request?.subtype === 'apply_flag_settings').map(row => row.request.settings.permissions.deny.some(isDesk));
    engines.config.desktopMcp = { enabled: true, autodetect: false }; Object.assign(app.InternalMcpHooks, { createNode: () => ({}), launchEnv: () => ({}), bindNode() {} });
    const desk = await thread(); process.env.TURN_END_SCRIPT = JSON.stringify({ does: [{ file: own('desk.txt') }] }); let known = false, before = 0; Object.assign(app.DesktopHandsHooks, { ready: async () => { known = true; }, denied: () => known && !before++ ? [] : ['message_box'] });   // free when it was asked, and held back again at the next look
    const hand = await app.runClaudeSubAgentOnce({ config: await app.readConfig(), parentSession: await app.loadSession(desk.id), task: 'HELPER', toolTier: 'exec', onEvent: () => {}, subagentId: 'sub_desk', permModeOverride: 'bypass', cwd: work });
    ok(hand.ok && !listed() && toldOff()[0] === false && toldOff()[1] === true, 'W a step of a crew: what it is told first is what it was started with, then what changed: ' + JSON.stringify([listed(), toldOff()]));
    let looks = 0; Object.assign(app.DesktopHandsHooks, { ready: async () => {}, denied: () => looks++ ? ['message_box'] : [] });   // free when the arguments are made, held back from then on
    await engines.run('claude', { session: await thread(false), script: { does: [{ file: own('desk2.txt') }] } }); ok(!listed() && toldOff().join() === 'true', 'W a turn: held back between its arguments and its start, so it is told: ' + JSON.stringify([listed(), toldOff()]));
    Object.assign(app.DesktopHandsHooks, { ready: hands.ready, denied: hands.denied }); Object.assign(app.InternalMcpHooks, mcp); engines.config.desktopMcp = { enabled: false, autodetect: false };

    Object.assign(engines.config, { engineMode: 'legacy', configExplicitKeysV1: ['engineMode'] });
    turn = await engines.run('claude', { session: await thread(), script: { does: [{ file: other('old.txt') }, { file: own('old.txt') }] } }); ok(turn.result.ok && !there('old.txt') && fs.existsSync(own('old.txt')), 'D the old chat engine: held as well');
    turn = await engines.run('claude', { session: await thread(false), script: { does: [{ file: own('plain.txt') }] } }); ok(turn.result.ok && !seen()[0].argv.includes('--input-format') && fs.existsSync(own('plain.txt')), 'D without anything read only it is started as before');
    engines.config.engineMode = 'interactive';

    const later = await thread(true, false), running = engines.run('claude', { session: later, script: { does: [{ file: other('first.txt') }, { file: other('second.txt'), after: 'pressed' }] } });
    await until(() => there('first.txt')); await F.readOnly(later.id, held); await until(() => kinds().includes('apply_flag_settings')); fs.writeFileSync(path.join(gate, 'pressed'), ''); await running;
    ok(there('first.txt') && !there('second.txt') && kinds().filter(kind => kind === 'initialize').length === 1, 'E made read only while the turn runs: held from then on: ' + kinds());

    const loses = await thread(true, false), off = path.join(root, 'off'); fs.mkdirSync(off); await F.add(loses.id, off);
    const goes = engines.run('claude', { session: loses, script: { does: [{ file: other('before.txt') }, { file: other('after.txt'), after: 'pressed' }, { file: path.join(off, 'x.txt') }, { file: own('after.txt') }] } });
    await until(() => there('before.txt')); const settings = path.join(process.env.RUYI_HOME, 'config.json'); fs.writeFileSync(settings, JSON.stringify({ ...JSON.parse(fs.readFileSync(settings, 'utf8')), workspaces: [{ path: off, read: true, write: false, execute: true }] })); app.__eval('invalidateConfigReads()');
    await F.remove(loses.id, held); await until(() => kinds().includes('apply_flag_settings')); fs.writeFileSync(path.join(gate, 'pressed'), ''); await goes;
    ok(there('before.txt') && !there('after.txt') && fs.existsSync(own('after.txt')), 'R taken away while the turn runs: held from then on, free in the own folder: ' + JSON.stringify(seen().find(row => row.step === 1)));
    ok(!fs.existsSync(path.join(off, 'x.txt')), 'R switched off in the settings while the turn runs: ' + JSON.stringify(seen().find(row => row.step === 2)));

    const both = await thread(), first = engines.run('claude', { session: both, script: { does: [{ file: own('one.txt') }, { file: own('late.txt'), after: 'pressed' }] } }); await until(() => fs.existsSync(own('one.txt'))); const old = seen()[0].pid;
    process.env.TURN_END_SCRIPT = JSON.stringify({ does: [{ file: own('two.txt') }] }); const next = app.runSessionTurn({ sessionId: both.id, message: 'newer', source: 'http', onEvent() {} }); await until(() => seen().some(row => row.pid !== old)); fs.writeFileSync(path.join(gate, 'pressed'), ''); await Promise.allSettled([first, next]);
    const newer = seen().filter(row => row.pid !== old); ok(newer.filter(row => row.type === 'control_response').length === 1 && newer.filter(row => row.request?.subtype === 'apply_flag_settings').length === 2 && fs.existsSync(own('two.txt')), 'V a newer turn: its program gets its own answers and no others: ' + newer.map(row => row.request?.subtype || row.type).join());
    const waits2 = await thread(), helped = engines.run('claude', { session: waits2, script: { helper: true, holds: 'pressed', does: [{ file: own('three.txt') }] } }); await until(() => fs.existsSync(own('three.txt'))); const gone = seen()[0].pid;
    process.env.TURN_END_SCRIPT = JSON.stringify({ rests: 400, does: [] }); const after = app.runSessionTurn({ sessionId: waits2.id, message: 'newer', source: 'http', onEvent() {} }); await until(() => seen().some(row => row.pid !== gone)); fs.writeFileSync(path.join(gate, 'pressed'), ''); await Promise.allSettled([helped, after]);
    ok(seen().some(row => row.pid === gone && row.answered), 'V the older one still answered'); ok(!seen().some(row => row.pid !== gone && /native-agent-continuation/.test(row.text || '')), 'V what Ruyi would ask the older one about its helpers does not go to the newer one');

    const halted = await thread(), ending = engines.run('claude', { session: halted, script: { holds: 'pressed', does: [{ file: own('s1.txt') }] } }); await until(() => fs.existsSync(own('s1.txt')));
    app.requestSessionExecutionStop(halted.id, app.sessionExecutionSnapshot(halted.id), 'stopped'); fs.writeFileSync(path.join(gate, 'pressed'), ''); await ending; ok(seen().some(row => row.answered) && !seen().some(row => row.closed) && !kinds().slice(3).includes('apply_flag_settings'), 'S stopped: its input was not ended before it was gone: ' + JSON.stringify(seen().slice(-2)));

    turn = await engines.run('claude', { session: await thread(), script: { rests: 1500, does: [{ file: own('q.txt') }] } }); const rows = seen(), at = key => rows.findIndex(row => row[key]);
    ok(turn.result.result?.ok && at('answered') > 0 && at('idle') > at('answered') && lastDeny() > at('idle') && at('closed') > lastDeny(), 'Q answered, idle, the tools taken away, its input ended: ' + [at('answered'), at('idle'), lastDeny(), at('closed')]);

    turn = await engines.run('claude', { session: await thread(), script: { half: true } });
    ok(turn.result.result?.ok === false && !/someone@exam/.test(JSON.stringify(turn.events) + JSON.stringify(turn.result) + JSON.stringify(turn.session)), 'P half a line of the channel is kept nowhere');

    turn = await engines.run('claude', { session: await thread(), script: { deaf: true, does: [{ file: own('deaf.txt') }] } }); ok(turn.result.ok && fs.existsSync(own('deaf.txt')), 'G a program that does not know the request goes on');

    // ── it is sure that it asks before it gets any work ──
    const said = (turn, state) => turn.events.filter(e => e.type === 'cli_rights' && e.state === state), index = test => seen().findIndex(test), line = async x => F.views(await app.loadSession(x.id), await app.readConfig()).find(view => view.path === held);
    const waits = await thread(), asked = engines.run('claude', { session: waits, message: 'FIRST', script: { confirms: 1500, does: [{ file: other('w.txt') }, { file: own('w.txt') }], next: [{ says: 'second' }] } });
    await until(() => kinds().includes('initialize')); const word = await app.steerSessionCore({ sessionId: waits.id, text: 'PUTIN' }); turn = await asked;
    ok(index(row => row.confirmed) > 0 && index(row => row.type === 'user') > index(row => row.confirmed), 'N no work before it has confirmed: ' + JSON.stringify(seen().map(row => Object.keys(row)[1]))); ok(word.body?.ok === true && /FIRST/.test(seen().find(row => row.turn === 0).text) && /PUTIN/.test(seen().find(row => row.turn === 1)?.text), 'N what the person puts in until then comes after the message');
    ok(!there('w.txt') && fs.existsSync(own('w.txt')) && !said(turn, 'unchecked').length && !(await line(waits)).open, 'N all is well: nothing is said about it');
    for (const [name, script] of [['says no', { deaf: true }], ['says nothing', { silent: true }]]) {
      const x = await thread(), from = Date.now(); turn = await engines.run('claude', { session: x, script: { ...script, does: [{ file: own(name + '.txt') }] } });
      // 墙钟上界豁免：防挂死的宽上界——没有确认时等 8 秒就开工；失败形态是等满控制消息自己的 60 秒，40 秒与两边都隔得开。
      ok(turn.result.ok && fs.existsSync(own(name + '.txt')) && Date.now() - from < 40000 && said(turn, 'unchecked').length === 1 && said(turn, 'unchecked')[0].bare === false && kinds().includes('apply_flag_settings') && seen()[0].argv.join(' ').includes('Edit('), `N it ${name}: the work is done, the rules stay, and it is said once`); ok(!(await line(x)).open, 'N a rule holds there: the line of the folder needs to say no more');
    }
    // The own folder in the read only one: no rule can say that.
    const inner = path.join(held, 'inner'); fs.mkdirSync(inner); const bare = await thread(); await app.mutateSession(bare.id, row => { row.cwd = inner; }); const inside = async script => engines.run('claude', { session: await app.loadSession(bare.id), input: { cwd: inner }, script });
    fresh(); turn = await inside({ deaf: true }); ok(said(turn, 'unchecked').length === 1 && said(turn, 'unchecked')[0].bare === true && !seen()[0].argv.join(' ').includes('Edit(') && (await line(bare)).open === true, 'N where no rule holds: the turn says it, and the line of the folder says it again');
    fresh(); turn = await inside({ does: [{ file: other('inner.txt') }] }); ok(!there('inner.txt') && !said(turn, 'unchecked').length && !(await line(bare)).open, 'N until one takes it up again');

    const boss0 = await app.loadSession((await thread()).id); process.env.TURN_END_SCRIPT = JSON.stringify({ confirms: 800, does: [{ file: other('crew0.txt') }] });
    const stop0 = new AbortController(), crew0 = await app.runClaudeSubAgentOnce({ ctrl: stop0, config: await app.readConfig(), parentSession: boss0, task: 'HELPER', toolTier: 'edit', onEvent: () => {}, subagentId: 'sub_0', permModeOverride: 'bypass', cwd: work }); ok(crew0.ok && !there('crew0.txt') && index(row => row.confirmed) > 0 && index(row => row.type === 'user') > index(row => row.confirmed), 'N a step of a crew: the same'); ok(require('events').getEventListeners(stop0.signal, 'abort').length === 0, 'M it has ended by itself: nobody listens to a stop any more');

    // ── its input ends once it is done, and only then ──
    const live = () => app.__eval('activeChildren'), idle = (rows = seen()) => rows.some(row => row.idle);
    const put = await thread(), wasPut = engines.run('claude', { session: put, script: { rests: 50, starts: 900, does: [{ file: own('k1.txt') }], next: [{ does: [{ file: own('k2.txt') }, { file: other('k2.txt') }], says: 'the last words', only: true }] } });
    await until(idle); await sleep(120); const late = await app.steerSessionCore({ sessionId: put.id, text: 'one more thing' }); turn = await wasPut; const rowsNow = seen();
    ok(late.body?.ok === true && fs.existsSync(own('k2.txt')) && !there('k2.txt') && rowsNow.findIndex(row => row.closed) > rowsNow.findLastIndex(row => row.answered), 'K a message put in just before its input would have ended: done, in the own folder only: ' + JSON.stringify(rowsNow.slice(-4)));
    const words = turn.session.messages.filter(m => m.role === 'assistant').map(m => m.content).join('\n'); ok(/done/.test(words) && /the last words/.test(words) && !/donethe/.test(words), 'K what it says only in its last result is there: ' + JSON.stringify(words));
    const ends = [], cp = require('child_process'), spawn = cp.spawn; cp.spawn = (...args) => { const child = spawn(...args), end = child.stdin?.end; if (end) child.stdin.end = (...more) => { if (child.exitCode === null && child.signalCode === null) ends.push(child.pid); return end.apply(child.stdin, more); }; return child; };
    try {
      const stops = await thread(), stopping = engines.run('claude', { session: stops, script: { rests: 50, does: [{ file: own('l1.txt') }] } }); await until(idle); await sleep(100); const pid = seen()[0].pid; app.requestSessionExecutionStop(stops.id, app.sessionExecutionSnapshot(stops.id), 'stopped'); await stopping; await sleep(400);
      ok(!seen().some(row => row.closed) && !ends.includes(pid) && !live().has(stops.id), 'L stopped after its answer, before its input ended: it does not end, the program is killed');
      const steps = (more = {}) => ({ task: 'HELPER', toolTier: 'edit', onEvent: () => {}, subagentId: 'sub_2', permModeOverride: 'bypass', cwd: work, ...more }), parent = async folder => app.loadSession((await thread(folder)).id), config = await app.readConfig();
      for (const folder of [true, false]) {
        const boss2 = await parent(folder), stop = new AbortController(), from = ends.length; process.env.TURN_END_SCRIPT = JSON.stringify({ holds: 'never', does: [{ file: own('m' + folder + '.txt') }] }); const crewRun = app.runClaudeSubAgentOnce(steps({ config, parentSession: boss2, ctrl: stop })); await until(() => fs.existsSync(own('m' + folder + '.txt'))); stop.abort(); const gave = await crewRun;
        ok(!gave.ok && (ends.length > from) === !folder, folder ? 'M a step of a crew that is stopped: its input does not end first' : 'B without anything read only it is stopped as ever: its input ends, then it is killed'); ok(require('events').getEventListeners(stop.signal, 'abort').length === 0, 'M and nobody listens to the stop any more');
      }
      process.env.WCW_TURN_IDLE_MS = '1000';   // it is silent for too long: the watchdog looks every five seconds
      for (const folder of [true, false]) { const from = ends.length; turn = await engines.run('claude', { session: await thread(folder), script: { holds: 'never', does: [] } }); ok(turn.events.some(e => /watchdog/.test(e.text || '')) && (ends.length > from) === !folder, folder ? 'L given up because it is silent: its input does not end first either' : 'B without anything read only as ever'); }
      delete process.env.WCW_TURN_IDLE_MS;
      // Words: of a result that says more than the text, of one that says the same once more, and after the last one.
      const talk = async script => { const x = await thread(), back = engines.run('claude', { session: x, script: { rests: 50, does: [], ...script } }); for (let i = 0; i < (script.next || []).length; i++) { await until(() => seen().filter(row => row.idle).length > i); await app.steerSessionCore({ sessionId: x.id, text: 'go on' }); } const done = await back; return [done.session.messages.filter(m => m.role === 'assistant').map(m => m.content).join('|'), done.events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('')]; };
      for (const [script, all, name] of [[{ gives: 'done, and more' }, 'done, and more', 'a result that says more than the text'], [{ next: [{ says: 'two', only: true }, { says: 'two', only: true }] }, 'done\n\ntwo', 'the same result twice'], [{ next: [{ says: 'two' }] }, 'done\n\ntwo', 'a second answer with its text'], [{ next: [{ says: 'well done', only: true }, { says: 'done', only: true }] }, 'done\n\nwell done\n\ndone', 'a short answer that the one before happens to end with']]) { const got = await talk(script); ok(got.every(one => one === all), `K ${name}, in the thread and on the page: ` + JSON.stringify(got)); }
      for (const [script, all, name] of [[{ gives: '', then: 'the tail' }, 'done\n\nthe tail', 'an empty result and words after it'], [{ then: 'the tail' }, 'done\n\nthe tail', 'words after the result']]) { const boss = await parent(true); process.env.TURN_END_SCRIPT = JSON.stringify({ does: [], ...script }); const gave = await app.runClaudeSubAgentOnce(steps({ config, parentSession: boss })); ok(gave.ok && gave.result === all, `M a step of a crew, ${name}: ` + JSON.stringify(gave.result)); }
      const queue = [], boss3 = await parent(true); process.env.TURN_END_SCRIPT = JSON.stringify({ rests: 50, starts: 900, does: [], next: [{ does: [{ file: own('m3.txt') }], says: 'the crew says it last', only: true }] }); const talks = app.runClaudeSubAgentOnce(steps({ config, parentSession: boss3, getSteer: () => queue.splice(0) })); await until(idle); queue.push('one more thing'); const gave = await talks;
      ok(gave.ok && fs.existsSync(own('m3.txt')) && gave.result === 'the crew says it last', 'M a step of a crew that is told one more thing: done, and its last words count: ' + JSON.stringify(gave.result));
      // Nothing read only: every event, as it comes; the watchdog ends the input, then kills.
      const plain = await thread(false), changes = engines.run('claude', { session: plain, script: { holds: 'pressed', does: [{ file: own('b9.txt') }] } }); await until(() => fs.existsSync(own('b9.txt'))); await app.updateSessionMeta(plain.id, { permissionMode: 'auto' }); app.__eval('RUYI_EVENTS').emit('session.permission_mode', { sessionId: plain.id }); await until(() => kinds().includes('set_permission_mode')); await sleep(300); fs.writeFileSync(path.join(gate, 'pressed'), ''); turn = await changes;
      ok(turn.events.some(e => e.type === 'raw_line' && /control_response/.test(e.line)) && turn.events.find(e => /control_response/.test(e.line || ''))?.seq > 0, 'B nothing read only: every line of the program is in the raw stream, also its answers');
    } finally { cp.spawn = spawn; }

    // ── a turn that is done is shown as done, and one that is never answered is given up: all at once, for they take half a minute ──
    const from = Date.now(), took = {}, timed = (name, run) => run.then(back => { took[name] = Date.now() - from; return back; }), begun = async count => { await until(() => seen().filter(row => 'text' in row).length >= count); };
    fs.rmSync(path.join(gate, 'seen'), { force: true }); const many = { stays: await thread(), never: await thread() }, crewBoss = await app.loadSession((await thread()).id), crewConfig = await app.readConfig();
    const apart = path.join(root, 'apart'); fs.mkdirSync(apart); await app.mutateSession(many.never.id, row => { row.cwd = apart; });   // in one folder they would wait for each other
    const stays = timed('stays', engines.run('claude', { session: many.stays, script: { stays: true, rests: 20, does: [{ file: own('z1.txt') }] } })); await begun(1);
    process.env.TURN_END_SCRIPT = JSON.stringify({ stays: true, rests: 20, does: [], says: 'x' }); const crewStays = timed('crew', app.runClaudeSubAgentOnce({ config: crewConfig, parentSession: crewBoss, task: 'HELPER', toolTier: 'edit', onEvent: () => {}, subagentId: 'sub_3', permModeOverride: 'bypass', cwd: work })); await begun(2);
    process.env.WCW_TURN_IDLE_MS = '2000'; const never = timed('never', engines.run('claude', { session: await app.loadSession(many.never.id), input: { cwd: apart }, script: { helper: true, mute: true, does: [] } })); await begun(3); delete process.env.WCW_TURN_IDLE_MS;
    const out = setTimeout(() => { for (const x of Object.values(many)) app.requestSessionExecutionStop(x.id, app.sessionExecutionSnapshot(x.id), 'stopped'); }, 100000), [done, crewDone, gaveUp] = await Promise.all([stays, crewStays, never]); clearTimeout(out);
    const last = back => back.session.messages.filter(m => m.role === 'assistant').at(-1) || {};
    // 墙钟上界豁免：防挂死的宽上界——收口后 30 秒不走就结束它，没人答复的 12 秒放弃；失败形态是一直开着，由本件在 100 秒叫停。
    ok(took.stays < 90000 && done.result.result.ok === true && /done/.test(last(done).content) && !last(done).error, `T its input has ended and it does not go: it is ended after ${took.stays} ms, and the turn counts as done`);
    ok(took.crew < 90000 && crewDone.ok && crewDone.result === 'done', `T the same for a step of a crew: ${took.crew} ms ${JSON.stringify(crewDone).slice(0, 120)}`);
    // 墙钟上界豁免：防挂死的宽上界，同上一条（如意自己补的那句一直没人答复）。
    ok(took.never < 90000 && gaveUp.result.result.errorClass === 'idle_timeout', `T what Ruyi asks after a helper is never answered, though it says all the time that it is there: given up after ${took.never} ms`);

    for (const [locale, yes, not] of [['zh-CN', /设成了只看/, /read only: nothing/], ['en-US', /read only: nothing is written/, /设成了只看/]]) {
      engines.config.locale = locale; turn = await engines.run('claude', { session: await thread(), script: { does: [{ file: other('say.txt') }] } }); const shown = turn.events.filter(e => e.type === 'tool_result' && e.id === 'w00'), text = JSON.stringify(shown.map(e => e.content));
      ok(shown.length === 1 && shown[0].isError === true && yes.test(text) && !not.test(text) && turn.events.filter(e => e.type === 'tool_use' && e.id === 'w00').length === 1, `A the page shows it once, in its language (${locale}): ${text.slice(0, 90)}`);
    }
    delete engines.config.locale;
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  await engines.close().catch(() => {});
  t.done({ exit: true });
})();
