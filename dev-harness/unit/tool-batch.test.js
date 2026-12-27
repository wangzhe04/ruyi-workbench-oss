'use strict';
// The rules of a batch of tool calls, shared by the main conversation and the sub-agents (06x-tool-batch.js). tool-batch-pairing.test.js
// runs both loops as a whole; here are the plain state objects, and the places where the two still differ.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { createToolCallIds, createToolBatchLedger, closeLastToolBatch, createLoopGuard, createToolCallCheck, remindInResult } =
  loadServerInternals(['createToolCallIds', 'createToolBatchLedger', 'closeLastToolBatch', 'createLoopGuard', 'createToolCallCheck', 'remindInResult']);

const call = (name, args = {}, id = 'c') => ({ id, name, rawArgs: JSON.stringify(args) });
const ids = calls => calls.map(tc => tc.id).join(' ');

test('ids: repeated and missing ones get the number of the round, ids of the history count, the service keeps its own', () => {
  const claim = createToolCallIds([{ role: 'user' }, { role: 'assistant', tool_calls: [{ id: 'call_1' }, { id: 7 }] }, { role: 'tool', tool_call_id: 'x' }]);
  const first = [{ id: 'call_1' }, { id: 'call_2' }, { id: 'call_2' }, {}, { id: 'call_2' }, { id: 'web', serverSide: true }, { id: 'web' }];
  claim(first, 3);
  assert.equal(ids(first), 'call_1_3 call_2 call_2_3 call_3 call_2_3_2 web web');
  const second = [{ id: 'call_2_3' }, { id: '7' }];
  claim(second, 4);
  assert.equal(ids(second), 'call_2_3_4 7_4');
  assert.doesNotThrow(() => claim(undefined, 5));
});

test('ledger: one answer for each call, a second one is dropped, the rest comes in order', () => {
  const history = [], calls = [call('a', {}, '1'), call('b', {}, 2), call('c', {}, '3')], batch = createToolBatchLedger(history, calls);
  assert.deepEqual(batch.answer({ id: '2' }, 'two'), { role: 'tool', tool_call_id: '2', content: 'two' });
  batch.answer(calls[1], 'again');
  assert.deepEqual(batch.rest(), [calls[0], calls[2]]);
  for (const tc of batch.rest()) batch.answer(tc, 'skipped');
  assert.deepEqual(history.map(row => row.tool_call_id + ':' + row.content), ['2:two', '1:skipped', '3:skipped']);
  assert.deepEqual(batch.rest(), []);
});

test('a conversation that ended inside a batch: only the last batch is closed, and only what is open', () => {
  const asked = { role: 'assistant', tool_calls: [{ id: 'a' }, { id: 'b' }] }, said = id => ({ role: 'tool', tool_call_id: id, content: 'x' });
  const history = [{ role: 'user' }, asked, said('b')];
  closeLastToolBatch(history, 'stopped'); closeLastToolBatch(history, 'stopped');
  assert.deepEqual(history.slice(2), [said('b'), { role: 'tool', tool_call_id: 'a', content: 'stopped' }]);
  for (const other of [[], [{ role: 'user' }], [asked, said('a'), said('b'), { role: 'user' }], [{ role: 'assistant', content: 'hi' }]]) {
    const before = JSON.stringify(other); closeLastToolBatch(other, 'stopped'); assert.equal(JSON.stringify(other), before);
  }
});

// Runs calls through a guard and returns one word for each: x refused, 3 the word at the third time, n<k> nothing new k times, - nothing.
function walk(kind, steps) {
  const guard = createLoopGuard(kind);
  return steps.map(([tc, result]) => {
    const step = guard.before(tc, JSON.parse(tc.rawArgs));
    if (step.refusal) { assert.equal(step.refusal.loopAborted, true); return step.recovery ? 'x' + step.recovery.remaining : 'X'; }
    const { warning, moving } = guard.after(step, result);
    return (warning ? (/第 3 次/.test(warning) ? '3' : 'n' + /\d+/.exec(warning)[0]) : '-') + (moving ? '!' : '');
  }).join(' ');
}
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i)), news = i => ({ ok: true, content: 'page ' + i }), same = { ok: true, content: 'same' };

test('the same call in a row: a word at the third time, refused at the fifth, two chances, then the end', () => {
  for (const kind of ['turn', 'subagent']) {
    assert.equal(walk(kind, times(16, i => [call('file_write', { path: 'a' }), news(i)])), '- - 3 - x1 - - 3 - x0 - - 3 - X X', kind);
    assert.equal(walk(kind, times(9, i => [call('file_write', { path: 'a', i: i % 2 }), news(i)])), times(9, () => '-').join(' '), kind + ': another call in between');
    assert.equal(walk(kind, times(7, i => [call('wait_agents'), same])), times(7, () => '-').join(' '), kind + ': waiting is no loop');
    assert.equal(walk(kind, times(7, () => [call('file_write', { path: 'a' }), { ok: false, code: 'resource_busy', error: 'busy ' + Math.random() }])), times(7, () => '-').join(' '), kind + ': the file is held by another agent');
    assert.match(walk(kind, times(7, i => [call('file_read', { path: 'a' }), news(i)])), /^[^xX]+$/, kind + ': reading again is never refused');
  }
});

test('a result that brings nothing new: every fourth time a word; looking around has twice the patience in the main conversation', () => {
  const run = (kind, name) => walk(kind, times(9, i => [call(name, { i }), same]));
  assert.equal(run('turn', 'http_request'), '- - - - n4 - - - n8');
  assert.equal(run('subagent', 'http_request'), '- - - - n4 - - - n8');
  assert.equal(run('turn', 'file_read'), '- - - - - - - - n8');
  assert.equal(run('subagent', 'file_read'), '- - - - n4 - - - n8');
  assert.equal(walk('subagent', [...times(5, i => [call('file_read', { i }), same]), [call('file_read', { i: 9 }), news(1)]]), '- - - - n4 -!', 'and things move again');
});

test('errors: the same error for the same arguments brings nothing new; another error or other arguments do', () => {
  const fail = error => ({ ok: false, error }), fetch = i => call('web_fetch', { url: 'https://example.com/' + i });
  for (const kind of ['turn', 'subagent']) {
    assert.equal(walk(kind, times(9, () => [fetch(1), fail('HTTP 404')])), '- - 3 - n4 - - - n8', kind + ': the same again');
    assert.equal(walk(kind, times(9, i => [fetch(i), fail('HTTP 404')])), times(9, () => '-').join(' '), kind + ': other arguments (a sub-agent counted these before)');
    assert.equal(walk(kind, times(9, i => [fetch(i % 2), fail('HTTP 404')])), times(9, () => '-').join(' '), kind + ': two calls in turn');
    assert.equal(walk(kind, times(9, i => [fetch(1), fail('HTTP ' + (500 + i))])), times(9, () => '-').join(' '), kind + ': another error each time');
    assert.equal(walk(kind, times(9, () => [fetch(1), { ok: false, error: { code: 'E', message: 'no' } }])), '- - 3 - n4 - - - n8', kind + ': an error that is no text');
    assert.equal(walk(kind, times(5, () => [call('http_request', { url: 'a' }), fail('no')])), '- - 3 - x1', kind + ': a call that changes something is refused at the fifth time, as before');
    assert.equal(walk(kind, times(9, () => [fetch(1), { ok: false, code: 'resource_busy', error: 'somebody is working on it' }])), times(9, () => '-').join(' '), kind + ': waiting for another agent, as the answer said');
    assert.equal(walk(kind, [...times(5, () => [fetch(1), fail('HTTP 404')]), [fetch(2), news(1)]]), '- - 3 - n4 -!', kind + ': and things move again');
  }
});

test('would a batch run into the guard: nothing is counted by asking', () => {
  const guard = createLoopGuard('turn'), write = call('file_write', { path: 'a' });
  assert.equal(guard.foresees(times(5, () => write)), true);
  assert.equal(guard.foresees(times(4, () => write)), false);
  assert.equal(guard.foresees([...times(4, () => write), call('file_read'), write]), false);
  assert.equal(guard.foresees(times(9, () => call('file_read'))), false);
  for (const _ of times(3, () => 0)) guard.after(guard.before(write, { path: 'a' }), news(1));
  assert.equal(guard.foresees([write, write]), true);
});

test('a reminder goes into an object; a list, a text or a frozen result stays as it is', () => {
  const result = { ok: true };
  remindInResult(result, { loopWarning: 'a', compactionWarning: false });
  assert.deepEqual(result, { ok: true, loopWarning: 'a' });
  const list = [1]; remindInResult(list, { loopWarning: 'a' }); assert.equal(list.loopWarning, undefined);
  for (const other of [null, undefined, 'text', Object.freeze({ ok: true })]) assert.doesNotThrow(() => remindInResult(other, { loopWarning: 'a' }));
});

test('arguments that cannot be read: the call does not run, and the model hears what to do about it', () => {
  const said = (kind, rawArgs, finish, extra) => createToolCallCheck(kind)({ name: 'file_write', rawArgs, ...extra }, {}, [], finish);
  for (const kind of ['turn', 'subagent']) {
    assert.deepEqual(said(kind, '{"path":"a"}', 'length'), {}, 'whole arguments run, however the answer ended');
    for (const [rawArgs, finish, words] of [['{"path": "C:/wor', 'length', /模型输出达到上限.*分几次写入/], ['[1]', 'tool_calls', /不是完整的 JSON 对象/], ['', '', /不是完整的 JSON 对象/]]) {
      const { refusal, how } = said(kind, rawArgs, finish);
      assert.equal(how, 'args_invalid'); assert.equal(refusal.ok, false); assert.equal(refusal.argsInvalid, true); assert.match(refusal.error, words);
    }
    const privacyError = { ok: false, code: 'privacy.arguments_invalid', error: 'x' };
    assert.equal(said(kind, '{', 'length', { privacyError }).refusal, privacyError);
  }
  const full = kind => said(kind, '{"a', 'model_context_window_exceeded').refusal.error;
  assert.match(full('turn'), /上下文窗口已满.*新开线程/);
  assert.match(full('subagent'), /上下文窗口已满.*已有的信息/, 'a sub-agent can neither compact nor open a thread');
});

test('a result fetched again after a compaction: a word at the second time, refused at the third, and waiting does not count', () => {
  for (const kind of ['turn', 'subagent']) {
    const check = createToolCallCheck(kind), read = call('file_read', { path: 'a' });
    const kept = [{ role: 'assistant', tool_calls: [{ id: 'c', function: { name: 'file_read', arguments: read.rawArgs } }] }, { role: 'tool', tool_call_id: 'c', content: '{"ok":true}' }];
    assert.deepEqual(check(read, {}, [], ''), {});
    assert.deepEqual(check(read, {}, kept, ''), {}, 'the result is still there');
    assert.deepEqual(check(read, {}, [], ''), {});
    const second = check(read, {}, [], ''), third = check(read, {}, [], '');
    assert.equal(second.refetch.action, 'warn'); assert.equal(second.refusal, undefined); assert.match(second.reminder, /第 2 次/);
    assert.equal(third.refusal.error, 'compaction_refetch_refused'); assert.equal(third.how, 'compaction_refetch_refused');
    for (const step of [{ exempt: true }, { waits: true }]) assert.deepEqual(check(read, step, [], ''), {});
  }
});

// 165 point 140: `npm init` in an open shell asks six questions, and Enter answers each. Only a shell that says the same again and again goes round in circles.
test('the same key sent to a program in a shell counts only while the program answers the same', () => {
  const enter = call('shell_send', { shellId: 's', input: '\n' }), questions = createLoopGuard('turn'), stuck = createLoopGuard('turn');
  for (let i = 0; i < 9; i++) { const step = questions.before(enter, { shellId: 's', input: '\n' }); assert.equal(step.refusal, undefined, 'question ' + i); assert.equal(questions.after(step, { ok: true, output: 'question ' + i + '?' }).warning, ''); }
  let refused = 0; for (let i = 0; i < 6 && !refused; i++) { const step = stuck.before(enter, { shellId: 's', input: '\n' }); if (step.refusal) refused = i; else stuck.after(step, { ok: true, output: '> ' }); }
  assert.ok(refused >= 4, 'nothing new: stopped as before (' + refused + ')');
});
