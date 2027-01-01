'use strict';
// When the input of a Claude Code process ends that asks Ruyi about its changes (05a followClaudeRights): not while it still does something, not when a message was put in, not once it was stopped;
// and not much later than that either, for a turn that is done has to be shown as done. With a clock of its own. In a real turn: claude-read-only.e2e.js.
require('../lib/self-isolate-home');
const { test, beforeEach, afterEach, after } = require('node:test'), assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals'), { ownClock, program, said, settle } = require('../lib/claude-program');
const S = loadServerInternals(['followClaudeRights', 'claudeTaskNews', 'flushWorkbenchLogs', 'AwakeTime', 'claudeAnswer']);
after(() => S.flushWorkbenchLogs());
const { result, running, idle, init, helper, command, over, list, letter, text, use, back, step, noise } = said, MINUTE = 60000;
const check = (judge = async () => '') => ({ tools: 'Write', names: ['Edit', 'Write'], env: { CLAUDE_CODE_SIMPLE: '0' }, failed: () => ({ code: 'check_failed', text: 'could not be checked' }), judge }), held = { mode: 'x', off: ['Edit(//c/a/**)'], hold: true };
let time; beforeEach(() => { time = ownClock(); }); afterEach(() => time.restore());
// What it says, in order; a number: so long nothing. After each answer the engine wants its input to end. -> after which step it did (undefined: not yet).
function play(at, steps) {
  let when;
  for (const [n, one] of steps.entries()) {
    if (typeof one === 'number') time.pass(one); else if (typeof one === 'function') one(at); else { at.says(one); if (one.type === 'result') at.end(); }
    if (at.ended() && when === undefined) when = n;
  }
  return when;
}
const ends = (...steps) => { const at = program(S, { check: check(), began: held }), when = play(at, steps); at.live.dispose(); assert.ok(at.ended() < 2); return when; };
const put = at => at.live.tookMessage();

test('nothing read only: nothing is counted, its input ends at once, and nobody listens afterwards', async () => {
  const at = program(S, { check: check() }); await settle();
  for (const odd of [{ type: 'assistant', message: { content: [null] } }, { type: 'user', message: { content: [null, 5] } }, { type: 'system', subtype: 'background_tasks_changed', tasks: [null] }, null, 5]) assert.equal(at.live.hear(odd), false);
  assert.equal(at.live.hear({ type: 'control_request', request_id: 'x', request: { subtype: 'hook_callback', callback_id: 'ruyi-read-only' } }), false);
  at.says(helper(), running, result); put(at); assert.equal(at.end(), 1); assert.deepEqual(at.sent, [{ type: 'END' }]); assert.equal(at.live.ready(), null);
  assert.equal(at.listeners(), 1); at.live.dispose(); assert.equal(at.listeners(), 0); assert.equal(time.active(), 0);
});

test('an odd event of one that asks is no reason to fall over', () => {
  const at = program(S, { check: check(), began: held });
  at.says({ type: 'assistant', message: { content: [null] } }, { type: 'user', message: { content: [null, 5, { type: 'text' }] } }, { type: 'user', message: {} }, { type: 'system', subtype: 'background_tasks_changed', tasks: [null] }, { type: 'system' }, null, 5); at.live.dispose();
});

test('an answer is the end when it says that it is idle', () => {
  assert.equal(ends(running, result, idle, 299), undefined); assert.equal(ends(running, result, idle, 300), 3);
  assert.equal(ends(running, result, 1000, idle, 300), 4); assert.equal(ends(result), 0, 'a version that does not tell its state');
});

test('a helper, by every way it says that it has ended, and the answer after it', () => {
  for (const end of [over(), letter(), letter('', 'agent_h1'), { type: 'system', subtype: 'task_updated', task_id: 'h1', patch: { status: 'completed' } }]) {
    assert.equal(ends(running, helper(), result, idle, MINUTE, end, 50, running, text('b'), result, idle, 300), 11, '2.1.201 is idle while it works: ' + JSON.stringify(end));
    assert.equal(ends(running, list('h1'), helper(), result, MINUTE, end, list(), 30, init, text('b'), result, idle, 300), 12, '2.1.358 is not, and lists it');
  }
  assert.equal(ends(running, helper(), result, idle, over('h1', 'killed'), 2999), undefined); assert.equal(ends(running, helper(), result, idle, over('h1', 'killed'), 3000), 5, 'no answer comes after it');
  assert.equal(ends(running, helper(), back('agent_h1', 'the text of the helper'), result, idle, 300), 5, 'one that was waited for');
  assert.equal(ends(running, helper(), back('agent_h1', 'Async agent launched successfully.\nagentId: h1'), result, idle, 3000), undefined, 'the receipt of one that goes on is not its end');
  const again = use('SendMessage', { to: 'h1', message: 'go on' });
  assert.equal(ends(running, helper(), over(), again, result, idle, MINUTE, over(), 60, running, result, idle, 300), 12, 'one that has ended is woken, and 2.1.201 does not say so');
  assert.equal(ends(running, helper(), over(), again, back('u1', 'no', true), result, idle, 300), 7, 'it was not reached'); assert.equal(ends(running, use('SendMessage', { to: 'nobody' }), result, idle, 300), 4);
});

test('a command in the background', () => {
  assert.equal(ends(running, command(), result, idle, MINUTE, over('c1'), 100, running, MINUTE, text('b'), result, idle, 300), 12, '2.1.201'); assert.equal(ends(running, command(), over('c1'), back('bash_c1'), result, idle, 300), 6, 'one that was waited for');
  assert.equal(ends(running, command(), back('bash_c1', 'Command running in background with ID: c1.'), result, idle, 3000), undefined, 'the receipt is not its end'); assert.equal(ends(running, command(), result, idle, 2 * MINUTE, over('c1', 'stopped'), 5000), 6, 'a server that was left running');
  assert.equal(ends(running, list('c1'), command(), result, idle, MINUTE, over('c1'), list(), 60, running, MINUTE, result, idle, 300), 13, '2.1.358 waits for it, and answers once more');
});

test('a turn that is done is shown as done, whatever else comes', () => {
  const loud = more => Array.from({ length: 900 }, () => [...noise, ...more, 3000]).flat();   // for 45 minutes
  for (const [name, before, most, more = [idle]] of [['the helper has ended, and nothing else is open', [running, helper(), result, letter(), idle], 3000], ['it never says that it is idle', [running, result], 2 * MINUTE, [running]],
    ['a helper that is never heard of again', [running, helper(), result, idle], 2.1 * MINUTE], ['a command that never ends', [running, list('c1'), command(), result, idle], 2.1 * MINUTE]]) {
    const at = program(S, { check: check(), began: held, answers: false }); play(at, before); const from = time.now(); let took = 0;
    for (const one of loud(more)) { if (typeof one === 'number') time.pass(one); else at.says(one); if (at.ended() && !took) took = time.now() - from; }
    assert.ok(took > 0 && took <= most, name + ': ' + took); at.live.dispose(); assert.equal(time.active(), 0);
  }
});

test('what moves puts it off, what only repeats itself does not', () => {
  const steps = same => Array.from({ length: 8 }, (_, i) => [step('h1', same ? 1 : i + 1), 100000]).flat(), started = [running, helper(), result, idle];
  assert.equal(ends(...started, ...steps(false)), undefined, 'a helper at work for a quarter of an hour'); assert.ok(ends(...started, ...Array.from({ length: 20 }, () => [step('h1', 1), 100000]).flat()) !== undefined, 'one that stands still, but says so');
  const beat = Array.from({ length: 24 }, () => [{ type: 'tool_progress', tool_use_id: 'b', elapsed_time_seconds: 1 }, 30000]).flat(); assert.equal(ends(...started, ...beat.slice(0, 30)), undefined, 'a tool may run for some minutes'); assert.ok(ends(...started, ...beat) !== undefined, 'but not for ever');
});

test('what still runs when nobody hears of it any more is stopped, and its last word is waited for', () => {
  const at = program(S, { check: check(), began: held }); play(at, [running, list('h1', 'c1'), helper(), command(), result, 2 * MINUTE]);
  assert.deepEqual(at.sent.filter(m => m.request?.subtype === 'stop_task').map(m => m.request.task_id), ['h1', 'c1']); assert.equal(at.ended(), 0);
  play(at, [over('h1', 'stopped'), over('c1', 'stopped'), list(), init, 30000, text('what was done'), result, idle, 300]); assert.equal(at.ended(), 1);
  assert.equal(at.sent.at(-2).request.settings.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, undefined); at.live.dispose();
  const deaf = program(S, { check: check(), began: held, answers: false }); play(deaf, [running, helper(), result, idle, 2 * MINUTE]); assert.equal(deaf.ended(), 0); time.pass(5000); assert.equal(deaf.ended(), 1);
  assert.equal(deaf.sent.at(-2).request.settings.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, '1000', 'nor does the program wait for it once more'); deaf.live.dispose();
});

test('a message that is put in: its input does not end before it is answered', () => {
  assert.equal(ends(running, result, idle, 250, put, 50), undefined); assert.equal(ends(running, result, idle, 250, put, 5000, running, 8 * MINUTE, text('b'), result, idle, 300), 11, 'however slow the model is');
  assert.equal(ends(running, result, put, idle, 5000, running, result, idle, 2999), undefined, 'it was idle before it read the message: perhaps that answer was for something else'); assert.equal(ends(running, result, put, idle, 5000, running, result, idle, 3000), 8);
  assert.equal(ends(running, put, 5000, text('b'), result, idle, 300), 6, 'read in the middle of the turn: nothing is waited for');
  assert.equal(ends(running, 100, put, 50, result, idle, 300), undefined, 'perhaps not read yet'); assert.equal(ends(running, 100, put, 50, result, idle, 3000), 6); assert.equal(ends(running, put, 50, result, 20, init, MINUTE, text('b'), result, idle, 300), 10, 'it was not');
  assert.equal(ends(put, result, 2999), undefined, 'a version that does not tell its state'); assert.equal(ends(put, result, 3000), 2); assert.equal(ends(put, result, 20, init, MINUTE, result, 3000), 6);
  assert.equal(ends(running, result, idle, 250, put, put, 100, running, result, idle, 2999), undefined, 'two messages, one answer'); assert.equal(ends(running, result, idle, 250, put, put, 100, running, result, 1000, init, MINUTE, result, idle, 300), 14);
  assert.equal(ends(running, helper(), result, idle, over(), 40, put, running, result, idle, 2999), undefined, 'that answer may be the one after the helper'); assert.equal(ends(running, result, idle, 250, put, running, 50, idle, 300), 8, 'it does something without an answer, such as a command of its own');
  assert.equal(ends(running, put, 50, result, idle, 10, put, running, result, idle, 2999), undefined, 'the first one may still be waiting');
  const quiet = program(S, { check: check(), began: held, silence: MINUTE }); play(quiet, [running, helper(), result, idle, 119000, put, 69000]); assert.deepEqual(quiet.stuck, [], 'the silence before it does not count'); quiet.live.dispose();
});

test('a message that nobody had time for yet is put in before the end, not lost', () => {
  const waiting = []; let at; at = program(S, { check: check(), began: held, more: () => { if (!waiting.length) return false; at.sent.push(waiting.shift()); put(at); return true; } });
  play(at, [running, result, idle, 275]); waiting.push({ type: 'user' }); time.pass(25); assert.equal(at.ended(), 0); assert.deepEqual(at.sent.at(-1), { type: 'user' }, 'and its tools are still there'); play(at, [20, running, MINUTE, text('b'), result, idle, 300]); assert.equal(at.ended(), 1); at.live.dispose();
});

test('what is open: the list of the program, what began since, and nothing lost by a mistake in between', () => {
  assert.equal(ends(running, list(), helper(), result, idle, 3000), undefined, 'an older list does not hide a new helper'); assert.equal(ends(running, list(), helper(), list('h1'), result, idle, MINUTE, over(), list(), 3000), 9);
  assert.equal(ends(running, helper(), use('SendMessage', { to: 'h1' }), back('u1', 'no', true), result, idle, 3000), undefined, 'a message to one at work was not delivered: it still works');
  const send = id => use('SendMessage', { to: 'h1' }, id), no = back('u1', 'no', true);
  for (const [name, more] of Object.entries({ 'the second message arrived': [send('u1'), send('u2'), no, back('u2')], 'it arrived first': [send('u1'), send('u2'), back('u2'), no], 'it began again': [send('u1'), helper(), no] })) assert.equal(ends(running, helper(), over(), ...more, result, idle, 3000), undefined, name);
  assert.equal(ends(running, helper(), over(), send('u1'), send('u2'), no, back('u2', 'no', true), result, idle, 300), 9, 'neither did');
  assert.equal(ends(running, list('h1'), helper(), list(), send('u1'), back('u1'), result, idle, 3000), undefined, 'the list says that it has ended, and then it is woken');
  const nameless = { type: 'system', subtype: 'task_started', task_id: 'h1', task_type: 'local_agent' }; assert.equal(ends(running, nameless, { type: 'system', subtype: 'task_notification', task_id: 'other', status: 'completed' }, result, idle, 3000), undefined, 'another one has ended');
});

test('each thing that runs is told to stop once, and a new one gets its own time', () => {
  const at = program(S, { check: check(), began: held }), stops = () => at.sent.filter(m => m.request?.subtype === 'stop_task').map(m => m.request.task_id).join(); play(at, [running, helper(), result, idle, 2 * MINUTE]); assert.equal(stops(), 'h1');
  play(at, [over('h1', 'stopped'), 40, running, helper('h2'), text('another one'), result, idle, 119000]); assert.deepEqual([stops(), at.ended()], ['h1', 0], 'not the five seconds of the first'); time.pass(1000); assert.equal(stops(), 'h1,h2'); time.pass(5000); assert.equal(at.ended(), 1, 'it does not stop'); at.live.dispose();
});

test('after it was told to stop, and did, nothing more may come: that is no reason for another two minutes', () => {
  assert.equal(ends(running, list('h1'), helper(), result, 2 * MINUTE, over('h1', 'stopped'), list(), 5000), 7); assert.equal(ends(running, list('h1'), helper(), result, 2 * MINUTE, over('h1', 'stopped'), list(), 100, init, MINUTE, result, idle, 300), 12, 'its last word is waited for');
  const at = program(S, { check: check(), began: held }); play(at, [running, helper(), result, idle, put]); for (let i = 0; i < 15; i++) { at.says(step()); time.pass(MINUTE); } assert.deepEqual(at.stuck, [false], 'a helper that only says that it is there does not keep a message waiting for ever'); at.live.dispose();
});

test('a last answer that is an error stays one, also when the program has to be ended', () => {
  for (const wrong of [{ ...result, is_error: true }, { type: 'result', subtype: 'error_during_execution' }]) { const at = program(S, { check: check(), began: held }); play(at, [running, wrong, idle, 300 + 30000]); assert.deepEqual([at.stuck, at.live.cut()], [[true], false]); at.live.dispose(); }
});

test('asked twice under one name: one answer, and no timer stays', async () => {
  const wait = []; const at = program(S, { check: check(() => new Promise(resolve => wait.push(resolve))), began: held }); await settle(); const before = time.active(); at.asks({ tool_name: 'Write' }, 'same'); at.asks({ tool_name: 'Write' }, 'same'); assert.equal(time.active(), before + 1); await settle(); wait[0](''); await settle(); assert.equal(at.sent.filter(m => m.response).length, 0);
  wait[1](''); await settle(); assert.deepEqual(at.sent.filter(m => m.response).map(m => m.response.response), [{}]); assert.deepEqual(at.logged.filter(row => /failed/.test(row.kind)), []); at.live.dispose(); assert.equal(time.active(), 0);
});

test('disposed while it is being told of new rights: the second half is not sent any more', async () => {
  const at = program(S, { check: check(), began: held, answers: false }); await settle(); const count = at.sent.length; await at.becomes({ mode: 'other', off: ['Bash'], hold: true }); assert.equal(at.sent.length, count + 1); at.live.dispose(); await settle(); assert.equal(at.sent.length, count + 1);
});

test('a message that is never answered: as long as any turn may be silent, whatever else comes, and then it is given up', () => {
  // It says at once when it begins with one: one that does not is not at work on it.
  for (const [name, before] of Object.entries({ 'put in by the person': [running, result, idle, 250, put], 'of Ruyi, before the end is asked for': [running, helper(), one => { one.says(result); put(one); one.end(); }], 'it says that it runs anew': [running, helper(), result, idle, over(), 50, running] })) for (const silence of [undefined, 3 * MINUTE]) {
    const at = program(S, { check: check(), began: held, silence }), most = /anew/.test(name) ? silence || 10 * MINUTE : 2 * MINUTE - 3000; play(at, before); const from = time.now(); let took = 0;
    for (let i = 0; i < 900; i++) { at.says(...noise); time.pass(3000); if (at.stuck.length && !took) took = time.now() - from; }
    assert.ok(took > most && took <= most + 15000, name + ': ' + took); assert.deepEqual([at.stuck, at.ended(), at.live.cut()], [[false], 0, false], 'not as if it were done'); at.live.dispose(); assert.equal(time.active(), 0);
  }
  const tool = program(S, { check: check(), began: held }); play(tool, [running, result, idle, 250, put, running, ...Array.from({ length: 50 }, () => [{ type: 'tool_progress', tool_use_id: 'b' }, 30000]).flat()]); assert.deepEqual(tool.stuck, [], 'a command that runs for long in that turn is no silence'); tool.live.dispose();
});

test('its input has ended, and it does not go: it is ended, and counts as done', () => {
  const at = program(S, { check: check(), began: held }); play(at, [running, result, idle, 300]); assert.equal(at.ended(), 1); for (let i = 0; i < 9; i++) { at.says(...noise); time.pass(3000); } assert.deepEqual([at.stuck, at.live.cut()], [[], false]); play(at, [text('one more word'), 29000]); assert.deepEqual(at.stuck, []);
  time.pass(1000); assert.deepEqual([at.stuck, at.live.cut()], [[true], true]); time.pass(60 * MINUTE); assert.equal(at.stuck.length, 1); at.live.dispose(); assert.equal(time.active(), 0);
  const gone = program(S, { check: check(), began: held }); play(gone, [running, result, idle, 300]); gone.live.dispose(); assert.equal(time.active(), 0); time.pass(MINUTE); assert.deepEqual(gone.stuck, []);
});

test('a change that it still asks about: the answer first, then the end', async () => {
  let say; const at = program(S, { check: check(() => new Promise(resolve => { say = resolve; })), began: held }); play(at, [running, helper(), result, idle]); const one = at.asks({ tool_name: 'Write' }); play(at, [over()]); time.pass(3500); assert.equal(at.ended(), 0);
  say(''); await settle(); assert.deepEqual(one.answer().response, {}, 'it is allowed, and not refused because the end is near'); time.pass(3000); assert.equal(at.ended(), 1); at.live.dispose();
});

test('the end in order: the tools are taken away, then its input ends', () => {
  const at = program(S, { check: check(), began: held }); play(at, [running, result, idle, 300]); const last = at.sent.slice(-2);
  assert.deepEqual(last[0].request.settings, { permissions: { deny: ['Edit(//c/a/**)', 'Edit', 'Write'] }, env: { CLAUDE_CODE_SIMPLE: '0' } }); assert.deepEqual(last[1], { type: 'END' }); at.live.dispose();
});

test('after an answer Ruyi may go on with a message of its own: what was to end before does not', () => {
  const at = program(S, { check: check(), began: held }); play(at, [running, helper(), result, idle]); at.says(over(), running, result, idle); time.pass(MINUTE); assert.equal(at.ended(), 0); play(at, [result, idle, 300]); assert.equal(at.ended(), 1); at.live.dispose();
});

test('stopped, replaced or gone: nothing ends, nothing is answered or asked any more, and nothing is left', async () => {
  for (const before of [[running, result, idle, 250], [running, helper(), result, idle, MINUTE], [running]]) {
    let say; const at = program(S, { check: check((call, stop) => new Promise(resolve => { say = resolve; stop.addEventListener('abort', () => at.stopped = true); })), began: held, answers: false }); play(at, before); const ask = at.asks({ tool_name: 'Write' }), count = at.sent.length, told = [at.logged.length, at.checked.length];
    at.live.dispose(); at.live.dispose(); assert.equal(time.active(), 0, 'no timer'); assert.equal(at.listeners(), 0, 'no listener'); assert.equal(at.stopped, true, 'nothing is looked up for it any more');
    say(''); await settle(); at.says(result, idle); put(at); assert.equal(at.asks({ tool_name: 'Write' }).mine, true); time.pass(30 * MINUTE); await settle();
    assert.equal(ask.answer(), undefined); assert.equal(at.sent.length, count, 'not a word to it'); assert.equal(at.ended(), 0); assert.equal(time.active(), 0); assert.deepEqual([at.logged.length, at.checked.length], told);
    let closed = 0; at.live.end(() => closed++); assert.equal(closed, 1, 'who ends it now decides alone'); assert.equal(at.sent.length, count);
  }
});

test('read only in the middle of a turn: the helpers at work count from then on', async () => {
  const at = program(S, { check: check(), helpers: () => [{ id: 'h1', call: 'agent_h1' }, { id: '', call: 'agent_h2' }] }); at.says(running, helper()); await at.becomes(held);
  play(at, [running, result, idle, MINUTE]); assert.equal(at.ended(), 0); play(at, [letter(), running, result, idle, 300]); assert.equal(at.ended(), 1); at.live.dispose();
});

test('the hour that the computer sleeps does not count', () => {
  const at = program(S, { check: check(), began: held, since: S.AwakeTime.since }), pass = ms => { for (; ms > 0; ms -= 5000) { time.pass(Math.min(ms, 5000)); S.AwakeTime.since(Date.now()); } };
  play(at, [running, helper(), result, idle]); pass(20000); const now = Date.now; Date.now = () => now() + 60 * MINUTE; pass(20000); assert.ok(!at.kinds().includes('stop_task')); pass(3 * MINUTE); assert.equal(at.ended(), 1); at.live.dispose(); Date.now = now;
});

test('the words of an answer: none lost, none twice', () => {
  const left = (text, from, result, several = true) => S.claudeAnswer(text, from, several).left(result), first = 'done\n\nnot ready', at = first.length;
  for (const [text, from, result, more] of [['', -1, 'x', 'x'], ['x', -1, 'x', ''], ['x', -1, 'x y', ' y'], ['checking\n\ndone', -1, 'done and more', ' and more'], ['checking\n\ndone', -1, 'done', ''], [first, at, 'ready', '\n\nready'], [first, at, 'not ready', ''], [first, at, first, ''], [first + '\n\nok', at, 'ok', ''], [first + '\n\n', at + 2, 'ready', 'ready']]) assert.equal(left(text, from, result), more, JSON.stringify([text, from, result]));
  // Without anything read only as ever: the result counts when there is no text, or none since Ruyi asked once more.
  for (const [text, from, result, more] of [['', -1, 'x', 'x'], ['x', -1, 'x y', ''], ['x\n\n', 3, 'x', 'x'], ['x\n\ny', 3, 'z', '']]) { assert.equal(left(text, from, result, false), more); assert.equal(S.claudeAnswer(text, from, false).gap, ''); }
});
