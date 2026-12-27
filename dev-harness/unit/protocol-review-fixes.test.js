'use strict';
// 2026-12-22 独立复审「多协议、压缩、唤醒」这一份的发现,每条一件,都先在修前的 server.js 上红过(RUYI_TEST_SERVER_JS)。
//   [R1] 切到宽档又改回来:延后落盘的旧补丁不许把宽档写回去、替用户放行。
//   [R2] 一个坏连接器工具只影响它自己;坏的太多就只用内置工具,回合不死;拒收的是历史里的内容就不记住。
//   [R3] 写在正文 <think> 里的思考,下一次请求照原样带回去。
//   [R5] 被顶掉的那句由接替的回合补进对话,撤回时两句一起还给用户。
//   [R4] 手动压缩在写摘要时,叫醒重试等一等;删掉的连接器重启后不再列在工具目录里。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-protocol-review-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
const S = require('../lib/server-internals').loadServerInternals(['readConfig', 'openAiStreamOnce', 'PROVIDER_WIRE_PROTOCOLS', 'providerDroppedNotices', 'conformingToolSchema', 'updateSessionMeta', 'saveSession', 'requestNativePermission',
  'nativeToolGate', 'liveSessionPermissionMode', 'turnSettlers', 'activeChildren', 'agentWakeRetries', 'providerCompactInFlight', 'retryAgentWake', 'createToolLoadingState', 'defaultConfig', 'clearPendingPermissions', 'rewindSession', 'loadSession'],
  { transform: source => { const limit = 'const SESSION_META_DEFER_TIMEOUT_MS = 180000;'; assert.ok(source.includes(limit)); return source.replace(limit, limit.replace('180000', '300')); } });
before(() => S.readConfig());   // as at every start: the settings are read before the first chat is written
const sleep = ms => new Promise(r => setTimeout(r, ms));
const seen = []; let reply = () => null;
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', d => { raw += d; });
  req.on('end', () => {
    const body = JSON.parse(raw); seen.push(body);
    const [status, said] = reply(body) || [200, req.url.includes('messages')
      ? { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }
      : { id: 'c', choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }];
    res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(said));
  });
});
after(() => { server.close(); server.closeAllConnections?.(); for (const t of S.agentWakeRetries.values()) clearTimeout(t.timer); fs.rmSync(root, { recursive: true, force: true }); });
const ready = new Promise(r => server.listen(0, '127.0.0.1', r));
async function send(protocol, where, body) {
  await ready; seen.length = 0;
  const chatUrl = `http://127.0.0.1:${server.address().port}/${where}/v1/${protocol === 'anthropic' ? 'messages' : 'chat/completions'}`;
  const result = await S.openAiStreamOnce({ chatUrl, headers: { 'content-type': 'application/json' }, body: structuredClone(body), ctrl: new AbortController(), onEvent() {}, markUsage() {}, rawSeqRef: {}, touch() {}, protocol: S.PROVIDER_WIRE_PROTOCOLS[protocol] });
  return { ...result, bodies: seen.slice(), last: seen.at(-1) };
}
const anthropicError = message => [400, { type: 'error', error: { type: 'invalid_request_error', message } }];
const NESTED = { type: 'object', properties: { item: { $ref: '#/$defs/I' }, n: { type: 'integer', minimum: 1, maximum: 5 } }, required: ['item'], additionalProperties: false, $defs: { I: { type: 'object', properties: { sku: { type: 'string' } }, required: ['sku'] } } };
const good = name => ({ name, description: name, input_schema: NESTED }), bad = name => ({ name, description: name, input_schema: { type: 'object', properties: { bad: { type: 'string' } } } });
const messages = tools => ({ model: 'claude-sonnet-4-6', max_tokens: 4096, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools, stream: true });
const refuseBad = body => { const i = (body.tools || []).findIndex(tool => 'bad' in (tool.input_schema.properties || {})); return i < 0 ? null : anthropicError(`tools.${i}.custom.input_schema.properties: Property keys should match pattern '^x$'`); };

test('[R1] a wide mode that was taken back is not brought back by its own late write', async () => {
  const id = 'sess_mode_back', at = new Date().toISOString();
  await S.saveSession({ id, title: 't', createdAt: at, updatedAt: at, messages: [{ role: 'user', content: 'hi' }], providerHistory: [{ role: 'user', content: 'hi' }], turnSeq: 1, permissionMode: 'default' });
  S.turnSettlers.set(id, { promise: new Promise(() => {}) }); S.activeChildren.set(id, { state: 'running' });
  try {
    await S.updateSessionMeta(id, { permissionMode: 'bypass' });
    await sleep(50);
    await S.updateSessionMeta(id, { permissionMode: 'default' });
    let answered = null; const modes = new Set();
    const asks = () => S.nativeToolGate(S.liveSessionPermissionMode(id) || 'default', 'edit', 'file_write', { path: 'C:/x/a.docx', content: '…' }) !== 'allow';
    S.requestNativePermission(id, 'file_write', { path: 'C:/x/a.docx' }, () => {}, 0, 'edit', null, { stillAsks: asks }).then(decision => { answered = decision; });
    for (let i = 0; i < 20; i += 1) { await sleep(50); modes.add(S.liveSessionPermissionMode(id)); }
    assert.deepEqual([[...modes], answered], [['default'], null], '旧补丁超时落盘时,档位不许闪回,等着的请求不许被放行');
  } finally { S.clearPendingPermissions(id); S.turnSettlers.delete(id); S.activeChildren.delete(id); }
});

test('[R2] one bad connector tool costs only itself', async () => {
  reply = refuseBad;
  const first = await send('anthropic', 'one', messages([good('crm__order'), bad('weather__q'), good('file_edit')]));
  assert.deepEqual([first.text, first.last.tools.map(tool => tool.name)], ['ok', ['crm__order', 'file_edit']]);
  assert.deepEqual(first.last.tools[0].input_schema, NESTED, '别的工具的参数定义一个字不动');
  const later = await send('anthropic', 'one', messages([good('crm__order')]));
  assert.deepEqual(later.last.tools[0].input_schema, NESTED, '以后的请求也不动');
});

test('[R2] many bad connector tools: the turn goes on with the built-in ones, and the next turn continues from there', async () => {
  reply = refuseBad;
  const tools = [good('file_edit'), ...Array.from({ length: 12 }, (_, i) => bad('erp__t' + i)), good('crm__order')];
  const first = await send('anthropic', 'many', messages(tools));
  assert.equal(first.text, 'ok', first.httpError);
  assert.ok(first.last.tools.some(tool => tool.name === 'file_edit'));
  assert.match(S.providerDroppedNotices(first.dropped, 'zh').join('\n'), /这一回合只用内置工具/);
  const again = await send('anthropic', 'many', messages(tools));
  assert.deepEqual([again.bodies.length, again.last.tools.map(tool => tool.name)], [1, ['file_edit']], '同一回合后面的步骤直接只带内置的,不再从头试一遍');
  const next = { ...messages(tools), messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }, { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, { role: 'user', content: [{ type: 'text', text: 'next' }] }] };
  const second = await send('anthropic', 'many', next);
  assert.deepEqual([second.text, second.last.tools.map(tool => tool.name)], ['ok', ['file_edit', 'crm__order']], '点名过的记住了,好的连接器工具回来了');
});

test('[R2] a gateway that refuses a keyword everywhere gets plain definitions for all, once', async () => {
  reply = body => { const i = body.tools.findIndex(tool => tool.function.parameters.additionalProperties !== undefined); return i < 0 ? null : [422, { detail: [{ type: 'extra_forbidden', loc: ['body', 'tools', i, 'function', 'parameters', 'additionalProperties'], msg: 'Extra inputs are not permitted' }] }]; };
  const tools = Array.from({ length: 30 }, (_, i) => ({ type: 'function', function: { name: 'crm__t' + i, parameters: NESTED } }));
  const got = await send('chat', 'plain', { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, stream: true });
  assert.deepEqual([got.text, got.last.tools.length, got.bodies.length], ['ok', 30, 3]);
  assert.deepEqual(got.last.tools[0].function.parameters.properties.item, { type: 'object', properties: { sku: { type: 'string' } }, required: ['sku'] }, '只剩指针的字段要展开,不能变成空的');
});

test('[R2] a limit on the number of tools keeps the built-in ones; an unclear complaint about tools ends without tools, not with a failed turn', async () => {
  const tools = ['crm__a', 'file_read', 'crm__b', 'file_edit'].map(name => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
  const ask = { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, stream: true };
  reply = body => (body.tools.length > 3 ? [400, { error: { message: "Invalid 'tools': array too long. Expected an array with maximum length 3, but got an array with length 4 instead." } }] : null);
  assert.deepEqual((await send('chat', 'count', ask)).last.tools.map(tool => tool.function.name), ['crm__a', 'file_read', 'file_edit']);
  for (const [i, message] of ['该模型暂不支持 Function Call 功能', 'This model\'s chat template does not contain a tool-use template; tools param requires --jinja flag', 'Tool use has not been enabled, because it is unsupported by this model', 'Something is wrong with the tools you sent'].entries()) {
    reply = body => (body.tools ? [400, { error: { message } }] : null);
    const got = await send('chat', 'none' + i, ask);
    assert.deepEqual([got.toolsRejected, got.toolsUnclear === true], [true, i === 3], message);
  }
  reply = () => [400, { error: { message: 'messages.3: `tool_use` ids were found without `tool_result` blocks' } }];
  assert.equal((await send('chat', 'history', ask)).toolsRejected, false, '说的是历史,去掉工具没有用');
});

test('[R2] a complaint about the history or a link does not switch thinking off for every conversation', async () => {
  reply = body => (body.thinking && body.messages.length > 1 ? anthropicError('messages.1.content.0.type: Expected `thinking` or `redacted_thinking`, but found `tool_use`. When `thinking` is enabled, a final `assistant` message must start with a thinking block') : null);
  const thinking = { type: 'enabled', budget_tokens: 2048 };
  const loop = [{ role: 'user', content: [{ type: 'text', text: 'a' }] }, { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'file_edit', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] }];
  const first = await send('anthropic', 'think', { ...messages([good('file_edit')]), thinking, messages: loop });
  assert.deepEqual([first.text, first.last.thinking], ['ok', undefined]);
  assert.match(S.providerDroppedNotices(first.dropped, 'zh').join(), /思考设置/, '要告诉用户');
  assert.deepEqual((await send('anthropic', 'think', { ...messages([good('file_edit')]), thinking })).bodies.map(body => body.thinking), [thinking]);
  let flagged = true;
  reply = () => (flagged ? (flagged = false, [400, { error: { message: 'Your prompt was flagged. See https://x.example/docs/guides/reasoning#advice-on-prompting', type: 'invalid_request_error', code: 'invalid_prompt' } }]) : null);
  const ask = { model: 'm', messages: [{ role: 'user', content: 'hi' }], reasoning_effort: 'high', stream: true };
  assert.deepEqual((await send('chat', 'effort', ask)).bodies.map(body => body.reasoning_effort), ['high']);
  assert.equal((await send('chat', 'effort', ask)).last.reasoning_effort, 'high');
});

test('[R3] thinking written into the text goes back the way the model wrote it', () => {
  const chat = S.PROVIDER_WIRE_PROTOCOLS.chat;
  const reply1 = chat.decodeCompletion({ choices: [{ message: { content: '<think>port is 8123</think>\n\nChecking.', tool_calls: [{ id: 'c1', function: { name: 'file_read', arguments: '{}' } }] } }] }, {});
  assert.deepEqual([reply1.text, reply1.reasoning], ['Checking.', 'port is 8123'], '界面上照旧分开');
  const row = { role: 'assistant', content: reply1.text, ...chat.assistantHistoryFields(reply1), meta: { replayRoute: 'x' } };
  assert.deepEqual(chat.encodeMessages({ model: 'm', messages: [row], stream: false }).messages, [{ role: 'assistant', content: '<think>port is 8123</think>\n\nChecking.' }]);
  const { reasoning_content, ...elsewhere } = row;
  assert.deepEqual(chat.encodeMessages({ model: 'm', messages: [elsewhere], stream: false }).messages, [{ role: 'assistant', content: 'Checking.' }]);
});

test('[R4] a retried wake-up waits while a manual compaction is writing its summary', async () => {
  const id = 'sess_wake_compact', at = new Date().toISOString();
  await S.saveSession({ id, title: 't', createdAt: at, updatedAt: at, messages: [{ role: 'user', content: 'hi' }], providerHistory: [{ role: 'user', content: 'hi' }], turnSeq: 3 });
  S.agentWakeRetries.set(id, { tries: 1, timer: null }); S.providerCompactInFlight.add(id);
  await S.retryAgentWake(id, ['run_1'], 3, 1);
  const waiting = S.agentWakeRetries.get(id);
  assert.ok(waiting && waiting.timer && waiting.tries === 1, '没有丢掉这次重试,过一会儿再来');
  clearTimeout(waiting.timer); S.agentWakeRetries.delete(id); S.providerCompactInFlight.delete(id);
});

test('[R4] a connector that was removed is gone from the saved tool list; one that is only starting stays', () => {
  const tool = name => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: { q: { type: 'string' } } } } });
  const own = ['file_read', 'tool_open', 'tool_call'].map(tool), crm = ['crm__order_list', 'crm__order_get'].map(tool), wiki = [tool('wiki__lookup')];
  const route = rows => Object.fromEntries(rows.map(row => { const [serverId, toolName] = row.function.name.split('__'); return [row.function.name, { serverId, toolName }]; }));
  const entry = id => ({ id, label: id, command: 'node', args: ['x.js'], enabled: true });
  const base = { ...(typeof S.defaultConfig === 'function' ? S.defaultConfig() : S.defaultConfig), toolLoadingMode: 'auto', desktopMcp: { enabled: false } };
  const state = (servers, rows, key, restoredDirectory) => S.createToolLoadingState({ ...base, externalMcpServers: servers }, '你好', [], own.concat(rows), route(rows), key, { freezeRoute: 'a'.repeat(64), restoredDirectory });
  const before = state([entry('crm'), entry('wiki')], [...crm, ...wiki], 'k1');
  assert.match(before.directory('zh-CN'), /order_list/);
  const saved = JSON.parse(JSON.stringify(before.savedDirectory()));
  assert.match(state([entry('crm'), entry('wiki')], wiki, 'k2', saved).directory('zh-CN'), /order_list/, '还在启动的连接器不改开头那段,省得整段重算');
  assert.doesNotMatch(state([entry('wiki')], wiki, 'k3', saved).directory('zh-CN'), /order_list/, '删掉的不再列着');
});

test('[R5] taking back a message that had pushed another one aside gives back both', async () => {
  const id = 'sess_overtaken', at = new Date().toISOString(), user = (content, turnSeq, more) => ({ role: 'user', content, turnSeq, createdAt: at, ...more });
  await S.saveSession({ id, title: 't', createdAt: at, updatedAt: at, turnSeq: 2, providerHistory: [], messages: [user('一', 1), { role: 'assistant', content: 'ok', turnSummary: { turnSeq: 1 } }, user('甲', 2, { overtaken: true }), user('乙', 2), user('插话', 2, { steered: true }), { role: 'assistant', content: 'done', turnSummary: { turnSeq: 2 } }] });
  const got = await S.rewindSession(id, 2, false);
  assert.deepEqual([got.ok, got.lastUserText, (await S.loadSession(id)).messages.length], [true, '甲\n\n乙', 2]);
});

test('[R6] a turn that failed altogether leaves no tool out later on, and a rejected tool comes back after a while', async () => {
  const tools = ['file_read', 'file_edit', 'web_fetch'].map(name => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } })), ask = { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, stream: true };
  reply = body => (body.tools?.length ? [422, { detail: [{ type: 'missing', loc: ['body', 'tools', 0, 'name'], msg: 'Field required' }] }] : null);
  assert.equal((await send('chat', 'relay', ask)).toolsRejected, true);
  reply = () => null;
  assert.deepEqual((await send('chat', 'relay', ask)).last.tools.map(tool => tool.function.name), ['file_read', 'file_edit', 'web_fetch'], '中转站修好之后,工具一件不少');
});

test('[R6] a limit on depth or enum size is not a limit on the number of tools', async () => {
  const tools = Array.from({ length: 30 }, (_, i) => ({ type: 'function', function: { name: 't' + i, parameters: { type: 'object', properties: {} } } })), ask = { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, stream: true };
  for (const [i, message] of ['Tool schemas exceed the maximum nesting depth of 5', 'tools.3.custom.input_schema.properties.x: enum exceeds maximum of 20 values', "Invalid 'tools[3].function.parameters.properties.x.enum': array too long. Expected an array with maximum length 10"].entries()) {
    let once = true; reply = () => (once ? (once = false, [400, { error: { message } }]) : null);
    const got = await send('chat', 'depth' + i, ask);
    assert.ok(got.last.tools.length >= 29, message + ' → ' + got.last.tools.length);
  }
});

test('[R7] every common way to say "too many tools" is understood, and the built-in ones stay', async () => {
  const tool = name => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }), tools = [...Array.from({ length: 20 }, (_, i) => tool('own_' + i)), ...Array.from({ length: 180 }, (_, i) => tool('srv__t' + i))];
  for (const [i, message] of ["'tools' : maximum number of items is 128", 'tools: List should have at most 128 items after validation, not 200', "Invalid 'tools': array too long. Expected an array with maximum length 128, but got an array with length 200 instead.", "Please ensure 'tools' has at most 128 items", 'Tool count 200 exceeds the limit of 128',
    "[] is too long - 'tools' maximum 128", 'tools size exceeds maximum 128', 'too many tools: maximum 128', 'At most 128 function declarations are allowed', 'You can use at most 128 tools'].entries()) {
    reply = body => (body.tools.length > 128 ? [400, { error: { message } }] : null);
    const ask = { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools, stream: true }, got = await send('chat', 'count' + i, ask);
    assert.deepEqual([got.last.tools.length, got.last.tools.filter(one => one.function.name.startsWith('own_')).length], [128, 20], message);
    assert.equal((await send('chat', 'count' + i, ask)).bodies.length, 1, '记住了,下一次不再试:' + message);
  }
  reply = () => null;
});
