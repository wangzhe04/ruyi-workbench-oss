'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-closing-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME = root;
const app = require('../lib/server-internals').loadServerInternals(['runSubAgentCore', 'flushWorkbenchLogs'], { withEval: true });
after(async () => { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
app.__eval('getCapabilities = async () => null; collectBridgedTools = async () => ({ tools: [], route: {} }); refreshLocalContextProbe = async () => {};');

// Exercise the helper loop and the wire encoder with a single local tool round.
async function finish(apiStyle, status, { repeat, rejectChoice, cancel } = {}) {
  const model = apiStyle === 'anthropic' ? 'claude-haiku-4-5' : 'gpt-5.6';
  const provider = { id: 'test', type: 'openai-compat', apiStyle, model, baseUrl: 'https://api.openai.com/v1' };
  const bodies = [], name = 'send_to_agent', args = { action: 'list' }, ctrl = new AbortController();
  let pending = true, executed = 0;
  app.__eval('post => { providerModelPostOnce = post; }')(async ({ body, assertRequest }) => {
    assertRequest?.();
    bodies.push(body);
    const first = bodies.length === 1;
    if (rejectChoice && body.tool_choice === 'none') return new Response('Unsupported parameter: tool_choice', { status: 400 });
    if (cancel && !first) ctrl.abort();
    if (status && !first && (repeat || bodies.length === 2)) return new Response(status === 400 ? 'maximum context length exceeded' : 'request too large', { status });
    const answer = 'finished', id = 'call_' + bodies.length;
    if (apiStyle === 'anthropic') return Response.json({ type: 'message', model, stop_reason: first ? 'tool_use' : 'end_turn',
      content: first ? [{ type: 'tool_use', id, name, input: args }] : [{ type: 'text', text: answer }] });
    if (apiStyle === 'responses') return Response.json({ status: 'completed', output: first
      ? [{ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) }]
      : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: answer }] }] });
    return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: first ? '' : answer,
      tool_calls: [{ type: 'function', id, function: { name, arguments: JSON.stringify(args) } }] } }] });
  });
  const result = await app.runSubAgentCore({
    parentSession: { id: 'sess_closing', cwd: root, turnSeq: 1 }, provider, config: { defaultWorkspace: root, permissionMode: 'bypass' },
    task: 'task', maxIters: 1, onEvent() {}, subagentId: 'sub_close', depth: 1, ctrl,
    sendToAgent: async () => { executed++; return { ok: true, status: 'listed' }; },
    workspaceFiles: { pending: () => pending, read: async () => { pending = false; return { rows: [{ path: 'early.txt' }], assert() {} }; } },
  });
  assert.equal(executed, 1, JSON.stringify(result));
  return { result, bodies };
}

for (const style of ['anthropic', 'responses']) test(style + ' preserves the first task with early workspace news through closing', async () => {
  const { result, bodies } = await finish(style);
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(bodies.length, 2);
  const [first, last] = bodies.map(b => (b.input || b.messages).find(m => m.role === 'user').content.map(block => block.text));
  assert.match(first.join(''), /task.*early\.txt/s);
  assert.deepEqual(last, first);
});

for (const [style, status] of [['chat', 400], ['chat', 413], ['anthropic', 400], ['responses', 413]]) test(style + ' HTTP ' + status + ' overflow at closing retries once without tools', async () => {
  const { result, bodies } = await finish(style, status);
  assert.ok(result.ok, JSON.stringify(result));
  assert.match(result.result, /^finished/);
  assert.equal(bodies.length, 3);
  const [, close, retry] = bodies;
  assert.ok(close.tools.length && (close.tool_choice?.type || close.tool_choice) === 'none');
  assert.equal(retry.tools, undefined);
  assert.equal(retry.tool_choice, undefined);
  const sent = JSON.stringify(retry.input || retry.messages);
  assert.match(sent, /early\.txt.*listed.*不要再调用任何工具/);
  if (style === 'anthropic') assert.doesNotMatch(sent, /"type":"tool_(use|result)"/);
  else assert.deepEqual(retry.input || retry.messages, close.input || close.messages);
});

test('closing stops on a second overflow, cancellation or an unrelated failure', async () => {
  for (const [status, count, cancel] of [[413, 3], [413, 2, true], [403, 2]]) {
    const { result, bodies } = await finish('chat', status, { repeat: true, cancel });
    assert.equal(result.ok, false);
    assert.equal(bodies.length, count);
  }
});

test('a compatibility retry that already dropped the tools is not repeated on overflow', async () => {
  const { bodies, result } = await finish('chat', 413, { repeat: true, rejectChoice: true });
  assert.equal(result.ok, false);
  assert.deepEqual(bodies.map(b => b.tool_choice), ['auto', 'none', undefined]);
});
