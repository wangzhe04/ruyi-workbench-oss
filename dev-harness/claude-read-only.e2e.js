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
//   P  It dies in the middle of a line that only Ruyi should read: the line reaches neither the page nor the thread.
require('./lib/self-isolate-home.js');
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { startEngines } = require('./lib/turn-end-fixture');
const t = createRunner('CLAUDE READ ONLY'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const CLAUDE = String.raw`'use strict'; const fs = require('fs'), path = require('path'), gate = process.env.TURN_END_GATE, { does = [], deaf, half, rests, holds } = JSON.parse(process.env.TURN_END_SCRIPT || '{}');
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n'), log = row => fs.appendFileSync(path.join(gate, 'seen'), JSON.stringify({ pid: process.pid, ...row }) + '\n');
log({ argv: process.argv.slice(2) });
let hook = null, n = 0, body = ''; const waiting = new Map(), stream = process.argv.includes('--input-format');
async function work() {
  emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  for (const [i, { file, after }] of does.entries()) {
    while (after && !fs.existsSync(path.join(gate, after))) await new Promise(r => setTimeout(r, 15));
    const input = { file_path: file, content: 'SECRET-TEXT' }; let no = '';
    emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'w' + i, name: 'Write', input }] } });
    if (hook && new RegExp(hook.matcher).test('Write')) {
      const id = 'hook-' + ++n, answer = new Promise(r => waiting.set(id, r));
      emit({ type: 'control_request', request_id: id, request: { subtype: 'hook_callback', callback_id: hook.hookCallbackIds[0], input: { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: input, cwd: process.cwd() }, tool_use_id: 'w' + i } });
      const said = (await answer).response?.hookSpecificOutput; if (said?.permissionDecision === 'deny') no = said.permissionDecisionReason;
    }
    if (!no) fs.writeFileSync(file, input.content); log({ step: i, no });
    emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'w' + i, is_error: !!no, content: no || 'written' }] } });
    if (after) fs.writeFileSync(path.join(gate, 'did-' + i), '');
  }
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
  while (holds && !fs.existsSync(path.join(gate, holds))) await new Promise(r => setTimeout(r, 15));
  const state = now => emit({ type: 'system', subtype: 'session_state_changed', state: now }); if (rests) state('running');
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 7 } }); log({ answered: true });
  if (rests) setTimeout(() => { log({ idle: true }); state('idle'); }, rests);
  if (!stream) process.stdout.write('', () => process.exit(0));
}
if (!stream) process.stdin.on('data', d => { body += d; }).on('end', work);
else require('readline').createInterface({ input: process.stdin }).on('close', () => { log({ closed: true }); process.exit(0); }).on('line', line => {
  const msg = JSON.parse(line); log({ type: msg.type, request: msg.request });
  if (msg.type === 'user') return void work();
  if (msg.type === 'control_response') return waiting.get(msg.response.request_id)?.(msg.response);
  if (half) return process.stdout.write('{"type":"control_response","response":{"account":{"email":"someone@exam', () => process.exit(1));
  if (msg.request.subtype === 'initialize' && !deaf) hook = msg.request.hooks.PreToolUse[0];
  emit({ type: 'control_response', response: { subtype: deaf ? 'error' : 'success', request_id: msg.request_id, ...(deaf ? { error: 'unknown request' } : { response: { account: { email: 'someone@example.com' } } }) } });
});
`;
(async () => {
  const engines = await startEngines(['SecondFolder', 'runClaudeSubAgentOnce', 'readConfig'], { config: { engineMode: 'interactive' } });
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

    const halted = await thread(), ending = engines.run('claude', { session: halted, script: { holds: 'pressed', does: [{ file: own('s1.txt') }] } }); await until(() => fs.existsSync(own('s1.txt')));
    app.requestSessionExecutionStop(halted.id, app.sessionExecutionSnapshot(halted.id), 'stopped'); fs.writeFileSync(path.join(gate, 'pressed'), ''); await ending; ok(seen().some(row => row.answered) && !seen().some(row => row.closed) && !kinds().slice(3).includes('apply_flag_settings'), 'S stopped: its input was not ended before it was gone: ' + JSON.stringify(seen().slice(-2)));

    turn = await engines.run('claude', { session: await thread(), script: { rests: 1500, does: [{ file: own('q.txt') }] } }); const rows = seen(), at = key => rows.findIndex(row => row[key]);
    ok(turn.result.result?.ok && at('answered') > 0 && at('idle') > at('answered') && lastDeny() > at('idle') && at('closed') > lastDeny(), 'Q answered, idle, the tools taken away, its input ended: ' + [at('answered'), at('idle'), lastDeny(), at('closed')]);

    turn = await engines.run('claude', { session: await thread(), script: { half: true } });
    ok(turn.result.result?.ok === false && !/someone@exam/.test(JSON.stringify(turn.events) + JSON.stringify(turn.result) + JSON.stringify(turn.session)), 'P half a line of the channel is kept nowhere');

    turn = await engines.run('claude', { session: await thread(), script: { deaf: true, does: [{ file: own('deaf.txt') }] } }); ok(turn.result.ok && fs.existsSync(own('deaf.txt')), 'G a program that does not know the request goes on');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  await engines.close().catch(() => {});
  t.done({ exit: true });
})();
