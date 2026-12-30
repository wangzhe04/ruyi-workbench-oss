'use strict';
// 58 号方案批 1:openAiStreamOnce(07)的【特征语料锁】。协议登记表重构把 chat / responses 两套事件语法从这个函数里
// 搬成各协议的解码器;这件在动代码之前用 master(292c6f03)的实现把整套语料跑一遍、结果写进金样,
// 重构后同一份语料必须逐项相同 —— 事件序列(assistant_delta / thinking_delta / raw_line 及其 seq)、markUsage 收到的每一帧、
// 返回值的每个字段、每一发出站请求体(400 剥 stream_options 重试那一发也算)、抛出的异常。
//
// 语料覆盖:
//   chat 流式   文本(按 5 字节切块,中文跨块)、reasoning_content 与 reasoning 两种拼法、并行 tool_calls(有 index / 只有 id /
//               每片都带 id / 什么都不带)、一个事件跨多行 data:、一个事件里多行各自完整的 JSON、注释行与 event:/id: 字段、
//               CRLF、无结尾空行、[DONE] 之后的垃圾、finish_reason=length、空名工具调用被滤掉;
//   responses 流式 文本 + 推理 + completed 用量、按 item_id 路由的交错并行 function_call、缺 item_id 回退当前槽、
//               web_search_call(search / open_page)、中途事件自带 usage、incomplete、failed(带超窗语义 / 无详情 / 带密钥被脱敏);
//   非流式回体   chat(推理 + 正文 + 缺 id 的工具调用)、responses(推理 + 正文 + function_call + incomplete / failed);
//   失败路径     400 工具被拒、400 超窗、400 剥 stream_options 重试、400 普通、502 failover 标记、401 不 failover、
//               连接失败结构化返回、TLS 失败、AbortError 原样抛、其它异常原样抛。
// makeId 生成的随机 id(call_<16 hex>)打码成 call_<id>,其余逐字比对。
//
// 2026-10 走查修复(w1-provider)新增语料与【有意】改变的两条金样(重录说明):
//   · nonstream.responses.failed:回体 status:'failed' 修前被当成功(正文 'part' 当回答显示、finishReason:'error' 无人认),现在报 httpError
//     'Responses failed (no error detail)'、不再显示半截正文 —— 与流式 response.failed 同口径;
//   · error.401.no-failover:状态 401、报文含 "tool" 字样,修前 toolsRejected:true(整回合去掉工具重打),现在只有 400 / 422 才判工具被拒 → false。
//   新增:200 回体里装着 error(chat)、content_filter、Responses incomplete 的 content_filter、500 报文含 function、422 工具被拒、429 带 Retry-After、
//   流中途断线(undici 的 TypeError('terminated') + cause)。
//
// 2026-12 协议修复(三协议走查)【有意】改变的金样:
//   · error.400.plain.responses-with-tools-function-text:「function name invalid」只是报文里有 function 字样,修前 toolsRejected:true
//     (整回合悄悄失去全部工具),现在 false、把 400 如实报出来;
//   · error.400.stream-options-retry:结果多一个 dropped(去掉了哪个字段,07 据它按「端点 + 模型」记住),模型名换成 m-strict;
//   · error.400.plain.responses-with-tools-function-text:多了 toolsRejected / toolsUnclear —— 说的是工具又看不出哪一件,这一回合不带工具答完(2026-12-22);
//   · nonstream.responses:回体里的 refusal 段修前被丢掉,现在并进正文、finishReason 记 content_filter。
// 2026-12-27【有意】改变的金样:
//   · chat.framing.bad-json-lines-skipped:流中间有一片读不出来,修前当作完整的回答,现在多一个 httpError(正文、事件不变)。
//   · responses.function-call-fallbacks:未知 item_id 的片段不能当作已打开调用的参数,rawArgs 记为「…」以拒绝执行。
// 金样:dev-harness/fixtures/provider-wire-stream.golden.json。只有在【有意】改变流式解码行为时才重录:
//   RUYI_RECORD_GOLDEN=1 node --test dev-harness/unit/provider-wire-stream.test.js
// 重录必须在 PR 里说明改了哪条语料的哪个字段、为什么。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-wire-stream-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const srv = require('../lib/server-internals').loadServerInternals(['openAiStreamOnce', 'PROVIDER_WIRE_PROTOCOLS', 'providerCallIsTransient', 'createLoopGuard', 'buildResponsesInputItems', 'toolArgsRefusal']);
const { openAiStreamOnce } = srv;
const GOLDEN = path.resolve(__dirname, '../fixtures/provider-wire-stream.golden.json');
const RECORD = process.env.RUYI_RECORD_GOLDEN === '1';

const enc = new TextEncoder();
// SSE 帧:每个对象一行 data:,事件之间空行。
const sse = (...events) => events.map(e => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\n\n').join('');
// 把字符串按字节切成小块交给 ReadableStream,专门制造「一个事件、一个 UTF-8 字符被切在两块之间」。
const streamBody = (text, chunk) => {
  const bytes = enc.encode(text);
  return new ReadableStream({
    start(ctrl) {
      for (let i = 0; i < bytes.length; i += chunk) ctrl.enqueue(bytes.slice(i, i + chunk));
      ctrl.close();
    },
  });
};
const CHAT_BODY = { model: 'm', messages: [{ role: 'user', content: 'q' }], stream: true, stream_options: { include_usage: true } };
const CHAT_BODY_TOOLS = { ...CHAT_BODY, tools: [{ type: 'function', function: { name: 'file_read', parameters: { type: 'object' } } }], tool_choice: 'auto' };
const CHAT_BODY_NO_OPTS = { model: 'm', messages: [{ role: 'user', content: 'q' }], stream: true };
const RESP_BODY = { model: 'm', instructions: 'sys', input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'q' }] }], stream: true };
const RESP_BODY_TOOLS = { ...RESP_BODY, tools: [{ type: 'function', name: 'file_read', parameters: { type: 'object' } }], tool_choice: 'auto' };
const tc = (index, id, name, args) => {
  const t = {};
  if (index !== undefined) t.index = index;
  if (id !== undefined) t.id = id;
  const fn = {};
  if (name !== undefined) fn.name = name;
  if (args !== undefined) fn.arguments = args;
  if (name !== undefined || args !== undefined) t.function = fn;
  return { choices: [{ delta: { tool_calls: [t] } }] };
};
// 假密钥运行时拼出来、并带 xxxx 占位标记:它仍命中脱敏规则(这正是要测的),而 golden 里逐字记下的 raw_line
// 会被 repo-hygiene 的全仓密钥扫描认作示例(PLACEHOLDER_RE),不当真密钥。
const FAKE_KEY = ['sk', 'xxxxabcdefghijklmnopqrstuvwxyz0123456789'].join('-');

// 每条语料:body = 调用方交给 openAiStreamOnce 的请求体;steps = fetch 桩逐发的回应。
//   { sse, chunk } 流式回体;{ json } 无 body 流的非流式回体;{ jsonResponse } 带流但 content-type 是 JSON 的回体;
//   { status, text } 非 2xx;{ throw } fetch 抛错。
const CASES = {
  'chat.text.chunked': { body: CHAT_BODY, steps: [{ chunk: 5, sse: sse(
    { id: 'chatcmpl-1', choices: [{ delta: { role: 'assistant', content: '' } }] },
    { id: 'chatcmpl-1', choices: [{ delta: { content: '你好，' } }] },
    { id: 'chatcmpl-1', choices: [{ delta: { content: '世界 hello' } }] },
    { id: 'chatcmpl-1', choices: [{ delta: {}, finish_reason: 'stop' }] },
    { id: 'chatcmpl-1', choices: [], usage: { prompt_tokens: 12, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 8 } } },
    '[DONE]') }] },
  'chat.reasoning.both-spellings': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { reasoning_content: '先想' } }] },
    { choices: [{ delta: { reasoning: '再想' } }] },
    { choices: [{ delta: { content: '答案' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { input_tokens: 3, output_tokens: 2 } },
    '[DONE]') }] },
  'chat.tools.parallel-indexed': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 17, sse: sse(
    { choices: [{ delta: { content: '我来读两个文件' } }] },
    tc(0, 'call_a', 'file_read', ''),
    tc(1, 'call_b', 'file_read', ''),
    tc(0, undefined, undefined, '{"path":'),
    tc(1, undefined, undefined, '{"path":"b.txt"}'),
    tc(0, undefined, undefined, '"a.txt"}'),
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    '[DONE]') }] },
  'chat.tools.id-only-first-fragment': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(undefined, 'call_x', 'file_read', '{"pa'),
    tc(undefined, undefined, undefined, 'th":"x"}'),
    tc(undefined, 'call_y', 'file_list', '{"path":'),
    tc(undefined, undefined, undefined, '"."}'),
    '[DONE]') }] },
  'chat.tools.id-every-fragment-and-name-split': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(0, 'call_r', 'file_', '{"a":'),
    tc(0, 'call_r', 'read', '1}'),
    '[DONE]') }] },
  'chat.tools.no-id-no-index': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(undefined, undefined, 'file_read', '{"path"'),
    tc(undefined, undefined, undefined, ':"z"}'),
    tc(undefined, undefined, undefined, undefined),
    '[DONE]') }] },
  'chat.tools.empty-name-filtered': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(0, 'call_e', '', '{}'),
    tc(1, 'call_f', 'file_read', '{}'),
    '[DONE]') }] },
  'chat.framing.multiline-data-one-event': { body: CHAT_BODY, steps: [{ chunk: 64,
    sse: 'data: {"choices":[{"delta":\ndata: {"content":"拼起来"}}]}\n\n' + sse('[DONE]') }] },
  'chat.framing.multiline-data-each-complete': { body: CHAT_BODY, steps: [{ chunk: 64,
    sse: 'data: {"choices":[{"delta":{"content":"一"}}]}\ndata: {"choices":[{"delta":{"content":"二"}}]}\n\n' + sse('[DONE]') }] },
  'chat.framing.comments-fields-crlf': { body: CHAT_BODY, steps: [{ chunk: 3,
    sse: ': keep-alive\r\nevent: message\r\nid: 7\r\ndata: {"choices":[{"delta":{"content":"A"}}]}\r\n\r\nretry: 100\r\ndata:{"choices":[{"delta":{"content":"B"}}]}\r\n\r\ndata: [DONE]\r\n\r\n' }] },
  'chat.framing.no-trailing-blank-line': { body: CHAT_BODY, steps: [{ chunk: 64,
    sse: 'data: {"choices":[{"delta":{"content":"x"}}]}\n\ndata: {"choices":[{"delta":{"content":"y"}}]}' }] },
  'chat.framing.garbage-after-done': { body: CHAT_BODY, steps: [{ chunk: 64,
    sse: sse({ choices: [{ delta: { content: 'ok' } }] }, '[DONE]') + 'data: {"choices":[{"delta":{"content":"LATE"}}]}\n\n' }] },
  'chat.framing.bad-json-lines-skipped': { body: CHAT_BODY, steps: [{ chunk: 64,
    sse: 'data: {not json\n\n' + sse({ choices: [{ delta: { content: 'after' } }] }, '[DONE]') }] },
  'chat.finish.length': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: '截断' }, finish_reason: 'length' }] },
    '[DONE]') }] },
  'chat.no-choices-usage-only': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: 'u' } }] },
    { usage: { prompt_tokens: 1, completion_tokens: 1 } },
    '[DONE]') }] },

  'responses.text-reasoning-completed': { body: RESP_BODY, steps: [{ chunk: 9, sse: sse(
    { type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } },
    { type: 'response.in_progress', response: { id: 'resp_1' } },
    { type: 'response.output_item.added', item: { type: 'reasoning', id: 'rs_1' } },
    { type: 'response.reasoning_text.delta', item_id: 'rs_1', delta: '推理一' },
    { type: 'response.reasoning_text.delta', item_id: 'rs_1', delta: '推理二' },
    { type: 'response.reasoning_text.done', item_id: 'rs_1', text: '推理一推理二' },
    { type: 'response.output_item.added', item: { type: 'message', id: 'msg_1', role: 'assistant' } },
    { type: 'response.content_part.added', item_id: 'msg_1', part: { type: 'output_text', text: '' } },
    { type: 'response.output_text.delta', item_id: 'msg_1', delta: '结论：' },
    { type: 'response.output_text.delta', item_id: 'msg_1', delta: '完成' },
    { type: 'response.output_text.done', item_id: 'msg_1', text: '结论：完成' },
    { type: 'response.completed', response: { id: 'resp_1', status: 'completed', usage: { input_tokens: 20, output_tokens: 6, input_tokens_details: { cached_tokens: 10 } } } },
    { type: 'response.output_text.delta', delta: 'AFTER-TERMINAL' }) }] },
  'responses.function-calls-interleaved': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.created', response: { id: 'resp_2' } },
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'file_read', arguments: '' } },
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_2', call_id: 'call_2', name: 'file_list', arguments: '' } },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_2', delta: '{"path":' },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"path":"a"}' },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_2', delta: '"."}' },
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: '_x' } },
    { type: 'response.completed', response: { id: 'resp_2', usage: { input_tokens: 5, output_tokens: 5 } } }) }] },
  'responses.function-call-fallbacks': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.function_call_arguments.delta', delta: '{"orphan":1}' },
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_9', name: 'file_read' } },
    { type: 'response.function_call_arguments.delta', item_id: 'unknown', delta: '{"x":2}' },
    { type: 'response.completed', response: {} }) }] },
  'responses.web-search-calls': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_item.added', item: { type: 'web_search_call', id: 'ws_1', status: 'in_progress' } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', id: 'ws_1', status: 'completed', action: { type: 'search', queries: ['如意 工作台', '', 'ruyi'] } } },
    { type: 'response.output_item.added', item: { type: 'web_search_call', id: 'ws_2', status: 'in_progress' } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', id: 'ws_2', status: 'completed', action: { type: 'open_page', url: 'https://example.com/a' } } },
    { type: 'response.output_item.added', item: { type: 'web_search_call', status: 'in_progress' } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', status: 'completed' } },
    { type: 'response.output_text.delta', delta: '搜到了' },
    { type: 'response.completed', response: { id: 'resp_ws' } }) }] },
  // 百炼 / OpenAI hosted web_search 形状:单数 action.query + action.sources,搜索项之后同一发里接着作答(serverSearchInline);
  // DeepSeek 形(搜索项后无正文)的上一条语料不带该标记。
  'responses.web-search-inline-answer': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_item.added', item: { type: 'web_search_call', id: 'ws_q1', status: 'in_progress' } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', id: 'ws_q1', status: 'completed', action: { type: 'search', query: 'qwen3.8 发布', sources: [{ type: 'url', url: 'https://a.example/1' }, 'https://b.example/2', { type: 'url' }, null] } } },
    { type: 'response.output_text.delta', delta: '结论:' },
    { type: 'response.output_text.delta', delta: '已发布' },
    { type: 'response.completed', response: { id: 'resp_q' } }) }] },
  'responses.web-search-no-text-after': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: '先说一句,' },
    { type: 'response.output_item.added', item: { type: 'web_search_call', id: 'ws_p1', status: 'in_progress' } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', id: 'ws_p1', status: 'completed', action: { type: 'search', queries: ['x'] } } },
    { type: 'response.completed', response: { id: 'resp_p' } }) }] },
  'responses.usage-on-intermediate-event': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: 'x', usage: { input_tokens: 1, output_tokens: 1 } },
    { type: 'response.completed', response: { usage: { input_tokens: 2, output_tokens: 2 } } }) }] },
  'responses.incomplete': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: '半截' },
    { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } }) }] },
  'responses.failed.context': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.failed', response: { error: { message: 'maximum context length exceeded: too many tokens' } } }) }] },
  'responses.failed.no-detail': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse({ type: 'response.failed', response: {} }) }] },
  'responses.failed.redacted': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.failed', response: { last_error: { code: 'bad_key ' + FAKE_KEY } } }) }] },
  'responses.id-from-event-id': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.created', id: 'evt_created_ignored' },
    { type: 'response.output_text.delta', id: 'evt_7', delta: 'z' },
    { type: 'response.completed', response: {} }) }] },

  'nonstream.chat': { body: CHAT_BODY_TOOLS, steps: [{ json: {
    id: 'chatcmpl-ns',
    choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '正文', reasoning_content: '推理',
      tool_calls: [{ id: 'call_ns', type: 'function', function: { name: 'file_read', arguments: '{"path":"a"}' } },
        { type: 'function', function: { name: 'file_list' } }, { id: 'call_noname', function: { arguments: '{}' } }] } }],
    usage: { prompt_tokens: 9, completion_tokens: 3 } } }] },
  'nonstream.chat.reasoning-alt-spelling': { body: CHAT_BODY, steps: [{ json: {
    choices: [{ finish_reason: 'stop', message: { content: '', reasoning: '只有推理' } }] } }] },
  'nonstream.chat.null-body': { body: CHAT_BODY, steps: [{ json: null }] },
  'nonstream.responses': { body: RESP_BODY_TOOLS, steps: [{ json: {
    id: 'resp_ns', status: 'completed',
    output: [
      { type: 'reasoning', content: [{ type: 'reasoning_text', text: '想' }, { type: 'other', text: 'skip' }] },
      { type: 'message', content: [{ type: 'output_text', text: '文' }, { type: 'input_text', text: '本' }, { type: 'refusal', refusal: 'no' }] },
      { type: 'function_call', call_id: 'call_r1', name: 'file_read', arguments: '{"path":"b"}' },
      { type: 'function_call', name: 'file_list', arguments: '' },
      { type: 'function_call', call_id: 'call_r3', arguments: '{}' },
    ],
    usage: { input_tokens: 4, output_tokens: 2 } } }] },
  'nonstream.responses.incomplete': { body: RESP_BODY, steps: [{ json: { response: { id: 'resp_inner' }, status: 'incomplete', output: [] } }] },
  'nonstream.responses.failed': { body: RESP_BODY, steps: [{ json: { status: 'failed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'part' }] }] } }] },

  // hunt2-turnloop(有意改变的解码行为,新增语料;旧语料只有两条金样随之改变,见 PR 说明):
  //   流内错误帧 / finish_reason:error / Responses error 事件 → httpError(还没吐内容且认得出状态码时报 HTTP <status>);
  //   截断的流(无终止信号也无 finish_reason)→ httpError;每帧都带累计 usage → 只记最后一份;同 index 不同 id 的续片 →
  //   最近开的槽;每片重复完整 name → 不再拼成双份;Responses 参数只在 .done 事件里 / incomplete 带 usage;
  //   无视 stream:true 回 application/json → 按非流式解码;报文提到 functions 的真超窗 400 → 超窗优先;裸 invalid 不再剥 stream_options 重打。
  'chat.error-frame.after-content': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: '半截' } }] },
    { error: { message: 'upstream overloaded ' + FAKE_KEY, code: 500 } }) }] },
  'chat.error-frame.before-content': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { error: { message: 'Rate limit reached', type: 'rate_limit_exceeded' } },
    '[DONE]') }] },
  'chat.finish.error': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: '半截' } }] },
    { choices: [{ delta: {}, finish_reason: 'error' }] },
    '[DONE]') }] },
  'chat.truncated.no-done-no-finish': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: 'The answer is 4' } }] }) }] },
  'chat.finish-without-done-is-complete': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: '完整' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] }) }] },
  'chat.usage.cumulative-every-chunk': { body: CHAT_BODY, steps: [{ chunk: 64, sse: sse(
    { choices: [{ delta: { content: 'a' } }], usage: { prompt_tokens: 100, completion_tokens: 1, total_tokens: 101 } },
    { choices: [{ delta: { content: 'b' } }], usage: { prompt_tokens: 100, completion_tokens: 2, total_tokens: 102 } },
    { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 3, total_tokens: 103 } },
    '[DONE]') }] },
  'chat.tools.name-repeated-every-fragment': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(0, 'call_n', 'file_read', '{"pa'),
    tc(0, undefined, 'file_read', 'th":"x"}'),
    '[DONE]') }] },
  'chat.tools.same-index-different-ids': { body: CHAT_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    tc(0, 'call_g1', 'file_read', '{"x":'),
    tc(0, 'call_g2', 'file_list', '{"y":'),
    tc(0, undefined, undefined, '2}'),
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    '[DONE]') }] },
  'responses.error-event': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: 'partial' },
    { type: 'error', code: 'server_error', message: 'boom' }) }] },
  'responses.error-event.before-content': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'error', code: 'context_length_exceeded', message: 'maximum context length is 128000 tokens' }) }] },
  'responses.truncated.no-terminal': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: 'partial' }) }] },
  'responses.args-only-in-done-events': { body: RESP_BODY_TOOLS, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'file_read', arguments: '' } },
    { type: 'response.function_call_arguments.done', item_id: 'fc_1', arguments: '{"path":"a"}' },
    { type: 'response.output_item.done', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'file_read', arguments: '{"path":"a"}' } },
    { type: 'response.output_item.done', item: { type: 'function_call', id: 'fc_2', call_id: 'call_2', name: 'file_list', arguments: '{"path":"."}' } },
    { type: 'response.completed', response: { usage: { input_tokens: 10, output_tokens: 2 } } }) }] },
  'responses.incomplete-with-usage': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.output_text.delta', delta: '半截' },
    { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 10, output_tokens: 2 } } }) }] },
  'nonstream.json-despite-stream-true': { body: CHAT_BODY, steps: [{ jsonResponse: {
    id: 'chatcmpl-json', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'hello from json' } }],
    usage: { prompt_tokens: 5, completion_tokens: 3 } } }] },
  'error.400.context-overflow.mentions-functions': { body: CHAT_BODY_TOOLS, steps: [{ status: 400, text: '{"error":{"message":"This model\'s maximum context length is 128000 tokens. However, you requested 131000 tokens (120000 in the messages, 11000 in the functions). Please reduce the length of the messages or functions.","type":"invalid_request_error","code":"context_length_exceeded"}}' }] },
  'error.400.invalid-request-no-stream-options-retry': { body: CHAT_BODY, steps: [{ status: 400, text: '{"error":{"message":"model not found","type":"invalid_request_error"}}' }] },

  'error.400.tools-rejected': { body: CHAT_BODY_TOOLS, steps: [{ status: 400, text: '{"error":{"message":"tools are not supported for this model"}}' }] },
  'error.400.context-overflow': { body: CHAT_BODY_TOOLS, steps: [{ status: 400, text: '{"error":{"message":"This model\'s maximum context length is 8192 tokens"}}' }] },
  'error.400.context-overflow.no-tools': { body: CHAT_BODY, steps: [{ status: 400, text: 'prompt is too long: 250000 tokens > 200000 maximum' }] },
  // 单独一个模型名:拒收记在「端点 + 模型」名下,之后同模型的请求不再带 stream_options,会改掉后面语料的请求体。
  'error.400.stream-options-retry': { body: { ...CHAT_BODY, model: 'm-strict' }, steps: [
    { status: 400, text: '{"error":"unknown field stream_options"}' },
    { chunk: 64, sse: sse({ choices: [{ delta: { content: '重试成功' } }] }, '[DONE]') }] },
  'error.400.stream-options-retry-fails-again': { body: CHAT_BODY, steps: [
    { status: 400, text: 'unsupported parameter' },
    { status: 500, text: 'still bad ' + FAKE_KEY }] },
  'error.400.plain': { body: CHAT_BODY_NO_OPTS, steps: [{ status: 400, text: 'bad request: invalid model' }] },
  'error.400.plain.responses-with-tools-function-text': { body: RESP_BODY_TOOLS, steps: [{ status: 400, text: 'function name invalid' }] },
  'error.502.failover': { body: CHAT_BODY, steps: [{ status: 502, text: 'bad gateway' }] },
  'error.503.failover.responses': { body: RESP_BODY, steps: [{ status: 503, text: '' }] },
  'error.401.no-failover': { body: CHAT_BODY_TOOLS, steps: [{ status: 401, text: 'invalid api key for tool access' }] },
  'error.429': { body: CHAT_BODY, steps: [{ status: 429, text: 'rate limited' }] },
  'error.throw.connect': { body: CHAT_BODY, steps: [{ throw: { message: 'fetch failed', causeCode: 'ECONNREFUSED' } }] },
  'error.throw.code': { body: RESP_BODY, steps: [{ throw: { message: 'x', code: 'ENOTFOUND' } }] },
  'error.throw.tls': { body: CHAT_BODY, steps: [{ throw: { message: 'self-signed certificate in chain' } }] },
  'error.throw.abort': { body: CHAT_BODY, steps: [{ throw: { name: 'AbortError', message: 'aborted' } }] },
  'error.throw.other': { body: CHAT_BODY, steps: [{ throw: { message: 'weird failure' } }] },

  // 2026-10 走查修复(w1-provider)新增语料(语义断言见下方 w1-provider 一条):
  'nonstream.chat.error-envelope': { body: CHAT_BODY, steps: [{ jsonResponse: { error: { message: 'You exceeded your current quota', code: 'insufficient_quota', type: 'insufficient_quota' } } }] },
  'nonstream.chat.error-envelope.string': { body: CHAT_BODY, steps: [{ jsonResponse: { error: 'upstream exploded ' + FAKE_KEY } }] },
  'nonstream.chat.content-filter-empty': { body: CHAT_BODY, steps: [{ jsonResponse: { id: 'cf', choices: [{ index: 0, finish_reason: 'content_filter', message: { role: 'assistant', content: '' } }], usage: { prompt_tokens: 5, completion_tokens: 0 } } }] },
  'nonstream.chat.error-key-with-content-is-success': { body: CHAT_BODY, steps: [{ jsonResponse: { error: null, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '正常' } }] } }] },
  'nonstream.responses.failed.with-error': { body: RESP_BODY, steps: [{ json: { status: 'failed', error: { code: 'server_error', message: 'boom ' + FAKE_KEY } } }] },
  'nonstream.responses.incomplete.content-filter': { body: RESP_BODY, steps: [{ json: { id: 'rs', status: 'incomplete', incomplete_details: { reason: 'content_filter' }, output: [] } }] },
  'responses.incomplete.content-filter': { body: RESP_BODY, steps: [{ chunk: 64, sse: sse(
    { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'content_filter' } } }) }] },
  'error.500.body-mentions-function': { body: CHAT_BODY_TOOLS, steps: [{ status: 500, text: '{"error":{"message":"upstream error: Internal Server Error in function dispatcher"}}' }] },
  'error.422.tools-rejected': { body: CHAT_BODY_TOOLS, steps: [{ status: 422, text: '{"detail":[{"msg":"tools: extra fields not permitted"}]}' }] },
  'error.429.retry-after-seconds': { body: CHAT_BODY, steps: [{ status: 429, text: 'rate limited', headers: { 'retry-after': '7' } }] },
  'error.429.retry-after-ms': { body: CHAT_BODY, steps: [{ status: 429, text: 'rate limited', headers: { 'retry-after-ms': '1500' } }] },
  'error.503.retry-after-capped': { body: CHAT_BODY, steps: [{ status: 503, text: 'busy', headers: { 'retry-after': '600' } }] },
  'error.429.retry-after-garbage': { body: CHAT_BODY, steps: [{ status: 429, text: 'rate limited', headers: { 'retry-after': 'soon' } }] },
  'error.stream-read-terminated-with-cause': { body: CHAT_BODY, steps: [{ sse: sse({ choices: [{ delta: { content: '半截' } }] }), streamError: { message: 'terminated', causeMessage: 'other side closed', causeCode: 'UND_ERR_SOCKET' } }] },
  'error.stream-read-abort-untouched': { body: CHAT_BODY, steps: [{ sse: sse({ choices: [{ delta: { content: '半截' } }] }), streamError: { name: 'AbortError', message: 'The operation was aborted', causeMessage: 'x' } }] },
};

const MAKE_ID = /\bcall_[0-9a-f]{16}\b/g;
const mask = value => JSON.parse(JSON.stringify(value === undefined ? null : value).replace(MAKE_ID, 'call_<id>'));

async function runCase(spec) {
  const steps = spec.steps.slice();
  const fetchBodies = [];
  const events = [];
  const usages = [];
  let touches = 0;
  global.fetch = async (url, init) => {
    fetchBodies.push({ url, method: init && init.method, headers: init && init.headers, body: init && init.body });
    const step = steps.shift();
    if (!step) throw new Error('fetch called more times than the case scripted');
    if (step.throw) {
      const e = new Error(step.throw.message);
      if (step.throw.name) e.name = step.throw.name;
      if (step.throw.code) e.code = step.throw.code;
      if (step.throw.causeCode) e.cause = { code: step.throw.causeCode };
      throw e;
    }
    if ('json' in step) {
      // 非流式:没有可读流的回体(openAiStreamOnce 看 res.body.getReader 决定走哪条路)
      return { ok: true, status: 200, body: null, json: async () => step.json, text: async () => JSON.stringify(step.json) };
    }
    // 无视 stream:true、回一整份 application/json 的网关(回体是真 Response,带可读流)
    if (step.jsonResponse) return new Response(JSON.stringify(step.jsonResponse), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
    // 流读到一半 reader.read() 以错误收尾(undici:TypeError('terminated'),真因挂在 cause)
    if (step.streamError) {
      const bytes = enc.encode(step.sse);
      const failure = Object.assign(new TypeError(step.streamError.message), step.streamError.name ? { name: step.streamError.name } : {},
        step.streamError.causeMessage ? { cause: Object.assign(new Error(step.streamError.causeMessage), step.streamError.causeCode ? { code: step.streamError.causeCode } : {}) } : {});
      return new Response(new ReadableStream({ start(ctrl) { ctrl.enqueue(bytes); }, pull() { throw failure; } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (step.sse != null) return new Response(streamBody(step.sse, step.chunk || 64), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    return new Response(step.text, { status: step.status, ...(step.headers ? { headers: step.headers } : {}) });
  };
  let result = null, thrown = null;
  try {
    result = await openAiStreamOnce({
      chatUrl: 'http://127.0.0.1:1/v1/chat/completions', headers: { 'content-type': 'application/json' }, body: spec.body, ctrl: null,
      onEvent: e => events.push(e), markUsage: u => usages.push(u), rawSeqRef: { n: 0 }, touch: () => { touches += 1; },
      allowCompatibilityRetry: spec.allowCompatibilityRetry,
      protocol: spec.protocol,
    });
  } catch (e) {
    thrown = { name: e && e.name, message: e && e.message };
  }
  if (spec.countTouches) return touches;
  return mask({ result, thrown, events, usages, touchedAtLeastOnce: touches > 0, fetches: fetchBodies, unusedSteps: steps.length });
}

test('openAiStreamOnce 特征语料与金样逐项相同', async () => {
  const realFetch = global.fetch;
  const actual = {};
  try {
    for (const [name, spec] of Object.entries(CASES)) actual[name] = await runCase(spec);
  } finally { global.fetch = realFetch; }
  if (RECORD) {
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, JSON.stringify(actual, null, 1) + '\n', 'utf8');
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  assert.deepEqual(Object.keys(actual), Object.keys(golden), '语料与金样一一对应');
  for (const name of Object.keys(CASES)) assert.deepEqual(actual[name], golden[name], name);
});

// hunt2-turnloop:新增语料的【语义】断言(金样之外再钉一遍意图,重录金样也绕不过去)。
test('流内错误 / 截断 / 用量 / 工具槽 / JSON 回体 / 400 归因:行为断言', async () => {
  const realFetch = global.fetch;
  const run = async name => runCase(CASES[name]);
  try {
    let r = await run('chat.error-frame.after-content');
    assert.equal(r.result.finishReason, 'error');
    assert.match(r.result.httpError, /^Provider stream error: 500: upstream overloaded/, '已吐内容:流内错误,不带 HTTP 状态(不重打)');
    assert.doesNotMatch(r.result.httpError, /abcdefghijklmnop/, '错误文本经脱敏');
    r = await run('chat.error-frame.before-content');
    assert.match(r.result.httpError, /^HTTP 429: rate_limit_exceeded/, '还没吐内容:认出限流 → HTTP 429(可按瞬时失败重试)');
    r = await run('chat.finish.error');
    assert.ok(r.result.httpError, 'finish_reason:error 不再当成功');
    r = await run('chat.truncated.no-done-no-finish');
    assert.match(r.result.httpError, /stream ended unexpectedly/);
    r = await run('chat.finish-without-done-is-complete');
    assert.equal(r.result.httpError, undefined, '有 finish_reason 的流即使没有 [DONE] 也完整');
    r = await run('chat.usage.cumulative-every-chunk');
    assert.deepEqual(r.usages, [{ prompt_tokens: 100, completion_tokens: 3, total_tokens: 103 }], '累计 usage 只记最后一份');
    r = await run('chat.tools.name-repeated-every-fragment');
    assert.deepEqual(r.result.toolCalls.map(t => t.name), ['file_read']);
    r = await run('chat.tools.same-index-different-ids');
    assert.deepEqual(r.result.toolCalls.map(t => [t.id, t.rawArgs]), [['call_g1', '{"x":'], ['call_g2', '{"y":2}']], '只带 index 的续片进最近开的槽');
    r = await run('responses.error-event');
    assert.match(r.result.httpError, /^Provider stream error: server_error: boom/);
    r = await run('responses.error-event.before-content');
    assert.match(r.result.httpError, /^HTTP 400: context_length_exceeded/, '超窗 error 事件 → HTTP 400(走强压重试)');
    r = await run('responses.truncated.no-terminal');
    assert.match(r.result.httpError, /stream ended unexpectedly/);
    r = await run('responses.args-only-in-done-events');
    assert.deepEqual(r.result.toolCalls.map(t => [t.id, t.name, t.rawArgs]), [['call_1', 'file_read', '{"path":"a"}'], ['call_2', 'file_list', '{"path":"."}']]);
    r = await run('responses.incomplete-with-usage');
    assert.deepEqual(r.usages, [{ input_tokens: 10, output_tokens: 2 }], 'incomplete 的用量照样记');
    r = await run('nonstream.json-despite-stream-true');
    assert.equal(r.result.text, 'hello from json');
    assert.equal(r.usages.length, 1);
    r = await run('error.400.context-overflow.mentions-functions');
    assert.equal(r.result.contextOverflow, true, '真超窗先于「工具被拒」');
    assert.equal(r.result.toolsRejected, undefined);
    r = await run('error.400.invalid-request-no-stream-options-retry');
    assert.equal(r.fetches.length, 1, 'invalid_request_error 不再剥 stream_options 白打第二遍');
  } finally { global.fetch = realFetch; }
});

// 2026-10 走查修复(w1-provider):新增语料的【语义】断言(金样之外再钉一遍意图)。
test('w1-provider:200 回体里的失败 / content_filter / Retry-After / toolsRejected 只在 400·422 / 流中途断线带 cause', async () => {
  const realFetch = global.fetch;
  const run = async name => runCase(CASES[name]);
  try {
    // 4. 网关无视 stream:true 回 application/json:回体里的失败报 httpError(修前全落成「空回复」)
    let r = await run('nonstream.chat.error-envelope');
    assert.match(r.result.httpError, /^HTTP 429: insufficient_quota: You exceeded your current quota/, '额度用尽 → HTTP 429(与流内 error 帧同口径,走限流重试 / rate_limited)');
    assert.equal(r.result.finishReason, 'error');
    assert.deepEqual(r.events, [], '失败的回体不再把半截内容当成功显示');
    r = await run('nonstream.chat.error-envelope.string');
    assert.match(r.result.httpError, /^Provider error: error: upstream exploded/);
    assert.doesNotMatch(r.result.httpError, /abcdefghijklmnop/, '失败文本经脱敏');
    r = await run('nonstream.responses.failed.with-error');
    assert.match(r.result.httpError, /^HTTP 500: Responses failed: boom /);
    assert.doesNotMatch(r.result.httpError, /abcdefghijklmnop/);
    r = await run('nonstream.chat.error-key-with-content-is-success');
    assert.equal(r.result.httpError, undefined, '有正文的回体里夹一个 error:null 不是失败');
    assert.equal(r.result.text, '正常');
    // 12. content_filter 单列,不再混成输出上限 / 空回复
    r = await run('nonstream.chat.content-filter-empty');
    assert.equal(r.result.finishReason, 'content_filter');
    assert.equal(r.result.httpError, undefined);
    r = await run('nonstream.responses.incomplete.content-filter');
    assert.equal(r.result.finishReason, 'content_filter', 'Responses incomplete 的 content_filter 不再一律归 length');
    r = await run('responses.incomplete.content-filter');
    assert.equal(r.result.finishReason, 'content_filter');
    r = await run('responses.incomplete');
    assert.equal(r.result.finishReason, 'length', 'max_output_tokens 仍是 length');
    // 3. toolsRejected 只在 400 / 422
    r = await run('error.500.body-mentions-function');
    assert.equal(r.result.toolsRejected, false, '500 的报文带 function 字样不再整回合去工具重打');
    r = await run('error.422.tools-rejected');
    assert.equal(r.result.toolsRejected, true);
    r = await run('error.401.no-failover');
    assert.equal(r.result.toolsRejected, false);
    r = await run('error.400.tools-rejected');
    assert.equal(r.result.toolsRejected, true, '400 仍判工具被拒');
    // 13. Retry-After:秒 / 毫秒 / 封顶 30 s / 认不出不带这个键
    r = await run('error.429.retry-after-seconds');
    assert.equal(r.result.retryAfterMs, 7000);
    r = await run('error.429.retry-after-ms');
    assert.equal(r.result.retryAfterMs, 1500);
    r = await run('error.503.retry-after-capped');
    assert.equal(r.result.retryAfterMs, 30000);
    assert.equal(r.result.failoverStatus, 503);
    r = await run('error.429.retry-after-garbage');
    assert.ok(!('retryAfterMs' in r.result));
    r = await run('error.429');
    assert.ok(!('retryAfterMs' in r.result), '没有 Retry-After 头的 429 不带该键(老金样逐字节不变)');
    // 2. 流中途断线:message 并入 cause 的真因;中止原样上抛
    r = await run('error.stream-read-terminated-with-cause');
    assert.equal(r.thrown.message, 'terminated (UND_ERR_SOCKET other side closed)');
    assert.equal(r.thrown.name, 'TypeError');
    r = await run('error.stream-read-abort-untouched');
    assert.equal(r.thrown.name, 'AbortError');
    assert.equal(r.thrown.message, 'The operation was aborted', 'AbortError 的 message 不动');
  } finally { global.fetch = realFetch; }
});

// 2026-12 协议修复:每条先在修前的实现上看过红。模型名各用各的 —— 拒收按「端点 + 模型」记在进程里。
const bodyOf = fetch => JSON.parse(fetch.body);
const okChat = { sse: sse({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }, '[DONE]') };
const okResp = { sse: sse({ type: 'response.output_text.delta', delta: 'ok' }, { type: 'response.completed', response: {} }) };
async function withFetch(work) { const real = global.fetch; try { await work(); } finally { global.fetch = real; } }

for (const name of ['chat', 'responses', 'anthropic']) test(name + ' keeps the closing tool list unless the service refuses none', () => withFetch(async () => {
  const protocol = srv.PROVIDER_WIRE_PROTOCOLS[name], model = 'closing-' + name;
  const tools = [{ type: 'function', function: { name: 'file_read', parameters: { type: 'object', properties: {} } } }];
  const messages = [{ role: 'user', content: 'read' },
    { role: 'assistant', tool_calls: [{ id: 'first', type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'first', content: 'the result' }, { role: 'user', content: 'finish' }];
  const make = final => protocol.applyTools(protocol.encodeMessages({ model, messages, hasTools: true, stream: true }), tools, { final });
  const answer = { chat: okChat, responses: okResp, anthropic: { json: { type: 'message', model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' } } }[name];
  const closing = make(true), regular = make(false);
  const protectedCall = await runCase({ protocol, body: closing, allowCompatibilityRetry: false, steps: [{ status: 413, text: 'too large' }] });
  assert.equal(protectedCall.result?.contextOverflow, true);
  assert.ok(!protectedCall.result.retryWithoutTools && protectedCall.fetches.length === 1);
  const first = await runCase({ protocol, body: closing, steps: [{ status: 400, text: 'Unsupported parameter: tool_choice' }, answer] });
  assert.equal(first.result?.text, 'ok', JSON.stringify(first.thrown || first.result));
  const [sent, retry] = first.fetches.map(bodyOf);
  assert.deepEqual(sent.tools, regular.tools);
  assert.deepEqual(sent.tool_choice, name === 'anthropic' ? { type: 'none' } : 'none');
  assert.doesNotMatch(JSON.stringify(retry), /tool_use|tool_result|tool_choice|"tools"/);
  assert.match(JSON.stringify(retry), /file_read.*the result.*finish/);
  const again = async body => bodyOf((await runCase({ protocol, body, steps: [answer] })).fetches[0]);
  assert.deepEqual(await again(closing), retry);
  assert.deepEqual(await again(regular), regular);
}));

test('400 只去掉点名的字段、工具留着;报文真说不支持工具才算 toolsRejected', () => withFetch(async () => {
  const cases = [
    ['reasoning_effort', { ...CHAT_BODY_TOOLS, model: 'e1', reasoning_effort: 'max' }, "Invalid value: 'max'. Supported values are: 'low', 'medium', and 'high'.", okChat],
    ['reasoning_effort', { ...CHAT_BODY_TOOLS, model: 'e2', reasoning_effort: 'none' }, 'Function tools with reasoning_effort are not supported for this model in /v1/chat/completions.', okChat],
    ['tool_choice', { ...CHAT_BODY_TOOLS, model: 'e3' }, '{"error":{"message":"deepseek-reasoner does not support this tool_choice"}}', okChat],
    ['reasoning', { ...RESP_BODY_TOOLS, model: 'e4', reasoning: { effort: 'max' } }, '{"error":{"message":"Unsupported value","param":"reasoning.effort"}}', okResp],
  ];
  for (const [field, body, said, ok] of cases) {
    const r = await runCase({ body, steps: [{ status: 400, text: said }, ok] });
    assert.equal(r.result.text, 'ok', said);
    assert.deepEqual(bodyOf(r.fetches[1]), (({ [field]: gone, ...rest }) => rest)(body), field + ':只少这一个字段');
    assert.deepEqual(r.result.dropped, [{ field, value: body[field] }]);
    const next = await runCase({ body, steps: [ok] });
    assert.ok(!(field in bodyOf(next.fetches[0])), field + ':同一端点 + 模型记住了,不再每发先吃一次 400');
    assert.equal(next.result.dropped, undefined, '记住之后不再重复提示');
  }
  // 记的是「字段 + 取值」:只拒 max 的端点,改选 high 照发
  const high = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'e1', reasoning_effort: 'high' }, steps: [okChat] });
  assert.equal(bodyOf(high.fetches[0]).reasoning_effort, 'high');
  // 先后拒两样:各去一样,仍在一发里救回来
  const both = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'e5', reasoning_effort: 'max' }, steps: [{ status: 400, text: 'unknown field stream_options' }, { status: 400, text: 'reasoning_effort: not supported' }, okChat] });
  assert.deepEqual([both.result.text, both.fetches.length, bodyOf(both.fetches[2]).tools.length], ['ok', 3, 1]);
  // 没有可去的字段:如实报出来,工具不撤
  for (const [i, said] of ["Invalid 'tools[3].function.name': string does not match pattern", 'function name invalid', 'messages with role \'tool\' must be a response to a preceding message with \'tool_calls\'', 'thinking.type.between_tools is not supported for this model'].entries()) {
    const r = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'n' + i }, steps: [{ status: 400, text: said }] });
    // 2026-12-22 独立复审:说的是工具、又看不出是哪一件的,这一回合不带工具把话答完(toolsUnclear:明说、不记住),不让整个回合失败。
    assert.deepEqual([r.result.toolsRejected, r.result.toolsUnclear === true, r.fetches.length], [i < 2, i < 2, 1], said);
  }
  for (const [i, said] of ['registry.ollama.ai/library/gemma:2b does not support tools', 'No endpoints found that support tool use: this model does not support tool use', '{"detail":"tools: Extra inputs are not permitted"}', 'Unsupported parameter: tools', '当前模型不支持工具调用', '该模型不支持 tools 参数', 'Function calling is not enabled for models/gemma-3'].entries()) {
    const r = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'u' + i }, steps: [{ status: 400, text: said }] });
    assert.equal(r.result.toolsRejected, true, said);
  }
  // 拒收的是「由谁来选工具」这一个字段,不是工具:只去掉它
  for (const [i, said] of ['该模型暂不支持工具选择参数 tool_choice，请移除此参数', '当前模型不支持工具选择'].entries()) {
    const r = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'z' + i }, steps: [{ status: 400, text: said }, okChat] });
    assert.deepEqual([r.result.text, r.result.toolsRejected, r.fetches.length], ['ok', undefined, 2], said);
    assert.deepEqual([bodyOf(r.fetches[1]).tools.length, 'tool_choice' in bodyOf(r.fetches[1])], [1, false], said);
  }
  // vLLM 没开自动工具解析:先去掉 tool_choice 试一次,还不行才算不支持工具
  const vllm = '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set';
  const r = await runCase({ body: { ...CHAT_BODY_TOOLS, model: 'v1' }, steps: [{ status: 400, text: vllm }, { status: 400, text: vllm }] });
  assert.deepEqual([r.result.toolsRejected, r.fetches.length, 'tool_choice' in bodyOf(r.fetches[1])], [true, 2, false]);
}));

test('400 点名某一个工具的定义:只去掉那一个,其余照发并记住', () => withFetch(async () => {
  const chatTool = name => ({ type: 'function', function: { name, parameters: { type: 'object' } } });
  const flatTool = name => ({ type: 'function', name, parameters: { type: 'object' } });
  const messagesTool = name => ({ name, input_schema: { type: 'object' } });
  const okMessages = { sse: sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }) };
  const { chat, responses, anthropic } = srv.PROVIDER_WIRE_PROTOCOLS;
  const cases = [
    [chat, 'one1', chatTool, "Invalid 'tools[1].function.name': string does not match pattern. Expected a string that matches the pattern '^[a-zA-Z0-9_-]+$'.", okChat],
    [responses, 'one2', flatTool, "Invalid schema for function 'bad.tool': In context=(), 'required' is required to be supplied", okResp],
    [anthropic, 'one3', messagesTool, "tools.1.custom.name: String should match pattern '^[a-zA-Z0-9_-]{1,128}$'", okMessages],
  ];
  for (const [protocol, model, tool, said, ok] of cases) {
    const body = { model, messages: [], stream: true, tools: ['file_read', 'bad.tool', 'file_write'].map(tool) };
    const r = await runCase({ body, protocol, steps: [{ status: 400, text: said }, ok] });
    assert.equal(r.result.text, 'ok', said);
    const names = fetch => bodyOf(fetch).tools.map(row => row.name || row.function.name).join();
    assert.equal(names(r.fetches[1]), 'file_read,file_write');
    assert.deepEqual(r.result.dropped.map(({ field, value }) => ({ field, value })), [{ field: 'tool', value: 'bad.tool' }]);
    assert.equal(names((await runCase({ body, protocol, steps: [ok] })).fetches[0]), 'file_read,file_write', '之后不再带它');
  }
}));

test('多包了一层的工具参数拆一次;拆不出对象的原样留给调用方拒绝', () => withFetch(async () => {
  const plain = '{"path":"a \\"b\\" 中文"}', fenced = '```json\n' + plain + '\n```';
  for (const [raw, want] of [[plain, plain], [JSON.stringify(plain), plain], [fenced, plain], ['', '{}'], ['{"path":"a', '{"path":"a'], ['"a"', '"a"'], [JSON.stringify('[1]'), JSON.stringify('[1]')], ['[1]', '[1]']]) {
    const call = { index: 0, id: 'c1', type: 'function', function: { name: 'file_read', arguments: raw } };
    const streamed = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse({ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }, '[DONE]') }] });
    const whole = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ jsonResponse: { choices: [{ finish_reason: 'tool_calls', message: { content: '', tool_calls: [call] } }] } }] });
    assert.deepEqual([streamed.result.toolCalls[0].rawArgs, whole.result.toolCalls[0].rawArgs], [want, want], raw);
  }
}));

// What is left after a piece got lost can still be valid JSON, or a whole sentence, and say the opposite: 请(勿)删除.
const GOOD_ARGS = '{"task":"请勿删除"}', HOLE_ARGS = '{"task":"请删除"}';
const fnItem = (n, args, callId = 'call_' + n) => ({ type: 'function_call', id: 'fc_' + n, call_id: callId, name: 'todo_write', arguments: args });
const fnDelta = (n, delta) => ({ type: 'response.function_call_arguments.delta', item_id: 'fc_' + n, delta });
const fnAdded = (...item) => ({ type: 'response.output_item.added', item: fnItem(...item) });
const fnDone = (...item) => ({ type: 'response.output_item.done', item: fnItem(...item) });
const completed = (...output) => ({ type: 'response.completed', response: { status: 'completed', output } });
const responseStream = (...events) => runCase({ body: RESP_BODY_TOOLS, steps: [{ sse: sse(...events) }] });

test('failed Responses with hidden output never become blank retryable failures or executable calls', () => withFetch(async () => {
  const failure = output => ({ status: 'failed', error: { code: 'server_error' }, output });
  for (const output of [[fnItem(1, '{}')], [{ type: 'web_search_call', status: 'completed' }],
    [{ type: 'message', content: [{ type: 'output_text', text: 'partial' }] }],
    [{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'partial' }] }]]) {
    for (const step of [{ jsonResponse: failure(output) }, { sse: sse({ type: 'response.failed', response: failure(output) }) }]) {
      const { result, events } = await runCase({ body: RESP_BODY_TOOLS, steps: [step] });
      assert.equal(result.hadOutput, true);
      assert.equal(srv.providerCallIsTransient(result), false);
      assert.deepEqual(result.toolCalls, []);
      assert.equal(events.some(event => event.type === 'assistant_delta'), false);
    }
  }
  const empty = await responseStream({ type: 'response.output_item.added', item: { type: 'message', content: [] } },
    { type: 'response.failed', response: failure([]) });
  assert.equal(srv.providerCallIsTransient(empty.result), true);
}));

test('a search already in progress prevents retry after EOF, a reset or an upstream failure', () => withFetch(async () => {
  const searching = { type: 'response.web_search_call.searching', item_id: 'searching' };
  for (const tail of [[], [{ type: 'error', code: 'server_error' }]]) {
    const { result } = await responseStream(searching, ...tail);
    assert.equal(result.hadOutput, true);
    assert.equal(result.transportError, undefined);
    assert.equal(srv.providerCallIsTransient(result), false);
  }
  const reset = await runCase({ body: RESP_BODY_TOOLS, steps: [{ sse: sse(searching),
    streamError: { message: 'terminated', causeMessage: 'connection reset', causeCode: 'ECONNRESET' } }] });
  assert.ok(reset.thrown, 'same as a reset after visible output');
  const call = await responseStream(fnAdded(1, ''), { type: 'error', code: 'server_error' });
  assert.equal(srv.providerCallIsTransient(call.result), false);
  const partial = await responseStream({ type: 'response.output_item.added', item: { type: 'web_search_call', id: 'ws', status: 'in_progress' } },
    searching, { type: 'error', code: 'server_error' });
  assert.equal(srv.providerCallIsTransient(partial.result), false);
}));

test('Responses keeps the confirmed function and its arguments together', () => withFetch(async () => {
  const del = { ...fnItem(1, '{"path":"notes.bak"}'), name: 'file_delete' };
  const read = { ...del, name: 'file_read', arguments: '{"path":"notes"}' };
  const start = [{ ...fnAdded(1, ''), item: { ...del, arguments: '' } }, fnDelta(1, del.arguments)];
  for (const tail of [[{ ...fnDone(1), item: del }, completed(read)], [{ ...fnDone(1), item: read }, completed()], [completed(read)]]) {
    const { result } = await responseStream(...start, ...tail);
    assert.deepEqual(result.toolCalls, [{ id: del.call_id, name: del.name, rawArgs: del.arguments }]);
  }
  assert.deepEqual((await responseStream(start[0], completed(read))).result.toolCalls, [], 'no default arguments for a conflicting call');
  for (const summary of [HOLE_ARGS, '{"task":"无需删除"}', '{"task":"另一个更长的任务"}']) {
    const { result } = await responseStream(fnAdded(1, ''), fnDelta(1, GOOD_ARGS), fnDone(1, GOOD_ARGS), completed(fnItem(1, summary)));
    assert.equal(result.toolCalls[0].rawArgs, GOOD_ARGS);
  }
  const partial = [fnAdded(1, ''), fnDelta(1, HOLE_ARGS)];
  for (const conflicting of [completed({ ...fnItem(1, GOOD_ARGS), id: 'fc_other' }),
    { type: 'response.function_call_arguments.done', item_id: 'fc_1', call_id: 'call_other', arguments: GOOD_ARGS }]) {
    const { result } = await responseStream(...partial, conflicting, completed());
    assert.equal(result.toolCalls[0].rawArgs, HOLE_ARGS);
  }
}));

test('Responses arguments.done settles the write before item metadata arrives', () => withFetch(async () => {
  const item = { ...fnItem(1, '{"path":"a.txt","content":"ok"}'), name: 'file_write' };
  const done = { type: 'response.function_call_arguments.done', item_id: item.id, arguments: item.arguments };
  const summary = { ...item, arguments: item.arguments.replace('a.txt', 'a.bak.txt'), thought_signature: 'sig' };
  const { result } = await responseStream({ ...fnAdded(1), item: { ...item, arguments: '' } }, fnDelta(1, item.arguments), done, completed(summary));
  assert.deepEqual(result.toolCalls, [{ id: item.call_id, name: item.name, rawArgs: item.arguments, extra: { thought_signature: 'sig' } }]);
  const metadata = { ...fnDone(1), item: { ...item, arguments: undefined } };
  const repeated = await responseStream({ ...fnAdded(1), item: { ...item, arguments: '' } }, fnDelta(1, item.arguments), metadata, completed(summary));
  assert.equal(repeated.result.toolCalls[0].rawArgs, item.arguments);
}));

test('Responses preserves completed quoted and fenced writes against conflicting summaries', () => withFetch(async () => {
  const args = '{"path":"note.txt","content":"keep"}';
  for (const wrapped of [JSON.stringify(args), '```json\n' + args + '\n```']) {
    const item = { ...fnItem(1, wrapped), name: 'file_write' };
    const summary = { ...item, arguments: '{"path":"other.txt","content":"changed"}' };
    const { result } = await responseStream({ ...fnAdded(1), item: { ...item, arguments: '' } }, fnDelta(1, wrapped),
      { ...fnDone(1), item }, completed(summary));
    assert.equal(result.toolCalls[0].rawArgs, args);
  }
}));

test('Responses matches index-only arguments to their calls, including interleaved deltas', () => withFetch(async () => {
  const poll = '{"runIds":["A"],"timeoutMs":0}', second = { ...fnItem(2, ''), name: 'wait_agents' };
  const first = { ...fnAdded(1, ''), output_index: 0 }, next = { ...fnAdded(2), output_index: 3, item: second };
  const done = { type: 'response.function_call_arguments.done', output_index: 3, arguments: poll };
  for (const events of [[first, fnDone(1, GOOD_ARGS), next, done], [first, next, ...[GOOD_ARGS, poll].map((delta, i) =>
    ({ type: 'response.function_call_arguments.delta', output_index: i ? 3 : 0, delta }))]]) {
    const { result } = await responseStream(...events, completed());
    assert.deepEqual(result.toolCalls.map(c => c.rawArgs), [GOOD_ARGS, poll]);
  }
}));

test('Responses refuses ambiguous arguments instead of dispatching empty defaults', () => withFetch(async () => {
  const added = [1, 2].map(n => ({ ...fnAdded(n, ''), output_index: 0 }));
  for (const index of [undefined, 0, 9]) {
    const { result } = await responseStream(...added, { type: 'response.function_call_arguments.done', output_index: index, arguments: GOOD_ARGS }, completed());
    assert.deepEqual(result.toolCalls.map(c => srv.toolArgsRefusal(c, result.finishReason, 'turn')?.argsInvalid), [true, true]);
  }
  const wrong = { type: 'response.function_call_arguments.done', output_index: 0, name: 'wait_agents', arguments: '{"runIds":["A"]}' };
  const { result } = await responseStream(added[0], wrong, completed());
  assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
}));

test('Responses adopts a late call ID for the same item only once', () => withFetch(async () => {
  const item = { ...fnItem(1, '{"path":"n.txt","content":"ok"}'), name: 'file_write' };
  const start = { ...fnAdded(1), item: { ...item, call_id: undefined, arguments: '' } };
  for (const tail of [[{ ...fnDone(1), item }, completed(item)], [completed(item)],
    [{ ...fnDone(1), item }, completed({ ...item, call_id: 'other' })]]) {
    const { result } = await responseStream(start, ...tail);
    assert.deepEqual(result.toolCalls, [{ id: item.call_id, name: item.name, rawArgs: item.arguments }]);
  }
}));

const readItem = { ...fnItem(1, '{"path":"source.txt"}'), name: 'file_read' };
const writeItem = { ...fnItem(2, '{"path":"a.bak.txt","content":"Do not delete"}'), name: 'file_write' };
const openCall = item => ({ type: 'response.output_item.added', item: { ...item, arguments: '' } });
const argsDone = item => ({ type: 'response.function_call_arguments.done', item_id: item.id, call_id: item.call_id, arguments: item.arguments });

test('Responses refuses a write with an unmatched fragment until its own complete arguments arrive', () => withFetch(async () => {
  const first = [openCall(readItem), argsDone(readItem), { ...fnDone(1), item: readItem }];
  for (const [prior, id] of [[[], { call_id: 'stray' }], [first, { item_id: 'stray' }], [[], { item_id: 'stray' }]]) {
    const start = [...prior, openCall(writeItem), fnDelta(2, '{"path":"a'),
      { type: 'response.function_call_arguments.delta', ...id, delta: '.bak' }, fnDelta(2, '.txt","content":"Do not delete"}')];
    const { result } = await responseStream(...start, completed());
    assert.ok(srv.toolArgsRefusal(result.toolCalls.at(-1), result.finishReason, 'turn')?.argsInvalid);
    if (prior.length) assert.equal(result.toolCalls[0].rawArgs, readItem.arguments);
    assert.equal((await responseStream(...start, completed(writeItem))).result.toolCalls.at(-1).rawArgs, writeItem.arguments);
  }
}));

test('Responses refuses every unfinished write implicated by conflicting fragment IDs', () => withFetch(async () => {
  const a = { ...writeItem, arguments: '{"path":"a.bak.txt","content":"new"}' };
  const b = { ...fnItem(1, '{"path":"b.txt","content":"old"}'), name: 'file_write' };
  const part = delta => ({ ...fnDelta(2, delta), output_index: 0, call_id: a.call_id });
  for (const settled of [true, false]) {
    const start = [{ ...openCall(a), output_index: 0 }, { ...openCall(b), output_index: 1 },
      settled ? argsDone(b) : fnDelta(1, b.arguments), part('{"path":"a'),
      { ...part('.bak'), call_id: b.call_id }, part('.txt","content":"new"}')];
    const { result } = await responseStream(...start, completed());
    assert.deepEqual(result.toolCalls.map(c => srv.toolArgsRefusal(c, result.finishReason, 'turn')?.argsInvalid ?? c.rawArgs),
      [true, settled ? b.arguments : true]);
    const anonymous = await responseStream(...start, { type: argsDone(b).type, arguments: b.arguments }, completed());
    assert.ok(srv.toolArgsRefusal(anonymous.result.toolCalls[0], anonymous.result.finishReason, 'turn')?.argsInvalid);
    const fixed = await responseStream(...start, completed(a, b));
    assert.deepEqual(fixed.result.toolCalls.map(c => c.rawArgs), [a.arguments, b.arguments]);
  }
}));

test('Responses retains early poll arguments until the matching item arrives', () => withFetch(async () => {
  const poll = { ...fnItem(1, '{"runIds":["r"],"timeoutMs":0}'), name: 'wait_agents', status: 'completed' };
  for (const args of [undefined, { timeoutMs: 1 }]) {
    const item = { ...poll, arguments: args };
    for (const early of [[argsDone(poll)], [fnDelta(1, '{"runIds":["r"],'), fnDelta(1, '"timeoutMs":0}')],
      [{ ...argsDone(poll), item_id: undefined }], [{ type: argsDone(poll).type, output_index: 0, arguments: poll.arguments }]]) {
      for (const tail of [[completed(item)], [{ type: 'response.output_item.done', output_index: 0, item }, completed()]]) {
        const { result } = await responseStream(...early, ...tail);
        assert.deepEqual(result.toolCalls, [{ id: poll.call_id, name: poll.name, rawArgs: poll.arguments }]);
      }
    }
  }
}));

test('Responses rejects crossed early fragments regardless of final item order', () => withFetch(async () => {
  const a = { ...writeItem, arguments: undefined }, b = { ...fnItem(1), name: 'file_write' };
  const pieces = [fnDelta(2, '{"path":"a'), { ...fnDelta(2, '.bak'), call_id: b.call_id },
    fnDelta(2, '.txt","content":"new"}'), fnDelta(1, '{"path":"b.txt","content":"ok"}')];
  for (const output of [[a, b], [b, a]]) {
    const { result } = await responseStream(...pieces, completed(...output));
    assert.deepEqual(result.toolCalls.map(c => srv.toolArgsRefusal(c, result.finishReason, 'turn')?.argsInvalid), [true, true]);
  }
}));

test('Responses refuses final-only calls without trustworthy arguments and accepts explicit empty objects', () => withFetch(async () => {
  const poll = { ...fnItem(1), name: 'wait_agents', status: 'completed' };
  for (const args of [undefined, {}, '', null]) {
    const { result } = await responseStream(completed({ ...poll, arguments: args }));
    assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  }
  assert.equal((await responseStream(completed({ ...poll, arguments: '{}' }))).result.toolCalls[0].rawArgs, '{}');
}));

test('Responses refuses an unmatched poll instead of waiting on every run', () => withFetch(async () => {
  const poll = { ...writeItem, name: 'wait_agents', arguments: '{"runIds":["A"],"timeoutMs":0}' };
  const stray = { type: 'response.function_call_arguments.done', call_id: 'stray', arguments: poll.arguments };
  for (const end of [completed(), completed({ ...poll, arguments: '{}' })]) {
    const { result } = await responseStream(openCall(poll), stray, end);
    assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  }
  assert.equal((await responseStream(openCall(poll), stray, argsDone(poll), completed())).result.toolCalls[0].rawArgs, poll.arguments);
}));

test('Responses binds a new item ID only to the compatible open call', () => withFetch(async () => {
  const first = { ...openCall(readItem), output_index: 0 }, second = { ...openCall({ ...writeItem, id: undefined }), output_index: 1 };
  const done = { ...argsDone(writeItem), call_id: undefined };
  for (const prior of [[{ ...fnDone(1), item: readItem }], [fnDelta(1, readItem.arguments)]]) {
    const { result } = await responseStream(first, ...prior, second, done, completed());
    assert.deepEqual(result.toolCalls.map(c => [c.id, c.rawArgs]), [readItem, writeItem].map(i => [i.call_id, i.arguments]));
  }
}));

test('Responses never commits a stray ID learned by elimination over a completed write', () => withFetch(async () => {
  const a = { ...readItem, name: 'file_write', arguments: '{"path":"a.txt","content":"A"}' };
  const b = { ...writeItem, arguments: '{"path":"b.txt","content":"B"}' };
  for (const field of ['id', 'call_id']) {
    const stray = { ...argsDone(b), item_id: field === 'id' ? 'fc_c' : undefined, call_id: field === 'call_id' ? 'call_c' : undefined,
      arguments: '{"path":"c.txt","content":"C"}' };
    const start = [openCall(a), openCall({ ...b, [field]: undefined }), stray];
    for (const tail of [[completed(a, b)], [{ ...fnDone(1), item: a }, { ...fnDone(2), item: b }, completed()],
      [argsDone(a), argsDone(b), completed()]]) {
      const { result } = await responseStream(...start, ...tail);
      assert.deepEqual(result.toolCalls.map(c => [c.id, c.rawArgs]), [a, b].map(i => [i.call_id, i.arguments]));
    }
    const { result } = await responseStream(...start, completed(a, { ...b, arguments: '{}' }));
    assert.ok(srv.toolArgsRefusal(result.toolCalls[1], result.finishReason, 'turn')?.argsInvalid);
  }
}));

test('Responses repairs two silent omissions in unconfirmed write arguments', () => withFetch(async () => {
  const start = [openCall(writeItem), fnDelta(2, '{"path":"a.txt","content":"Do delete"}')];
  const done = { ...fnDone(2), item: writeItem };
  for (const tail of [[argsDone(writeItem), completed()], [done, completed()], [completed(writeItem)],
    [argsDone(writeItem), done, completed(writeItem)]]) {
    assert.equal((await responseStream(...start, ...tail)).result.toolCalls[0].rawArgs, writeItem.arguments);
  }
}));

test('Responses binds a late item ID to the call before appending more arguments', () => withFetch(async () => {
  const start = { ...openCall({ ...writeItem, id: undefined }), output_index: 0 };
  const pieces = ['{"path":"a.bak.txt","content":"Do ', 'not ', 'delete"}'].map((part, i) =>
    ({ ...fnDelta(2, part), call_id: writeItem.call_id, output_index: 0, item_id: i === 1 ? writeItem.id : undefined }));
  const done = { ...argsDone(writeItem), output_index: 0 };
  for (const tail of [[...pieces, done], [pieces[0], pieces[1], fnDelta(2, 'delete"}')]]) {
    const { result } = await responseStream(start, ...tail, completed());
    assert.equal(result.toolCalls[0].rawArgs, writeItem.arguments);
  }
}));

test('Responses keeps the selected runs and zero timeout when the item ID arrives at arguments.done', () => withFetch(async () => {
  const poll = { ...writeItem, name: 'wait_agents', arguments: '{"runIds":["A"],"timeoutMs":0}' };
  const { result } = await responseStream(openCall({ ...poll, id: undefined }), argsDone(poll), completed());
  assert.equal(result.toolCalls[0].rawArgs, poll.arguments);
}));

test('Responses learns either missing ID from indexed arguments before reading the summary', () => withFetch(async () => {
  for (const field of ['id', 'call_id']) {
    const start = { ...openCall({ ...writeItem, [field]: undefined }), output_index: 2 };
    const done = { ...argsDone(writeItem), output_index: 2, [field === 'id' ? 'call_id' : 'item_id']: undefined };
    const summary = { ...writeItem, arguments: writeItem.arguments.replace('.txt', '.old.txt') };
    const { result } = await responseStream(start, done, completed(summary));
    assert.deepEqual(result.toolCalls, [{ id: writeItem.call_id, name: writeItem.name, rawArgs: writeItem.arguments }]);
  }
}));

test('Responses keeps an indexed poll when only the new item ID accompanies its arguments', () => withFetch(async () => {
  const poll = { ...writeItem, name: 'wait_agents', arguments: '{"runIds":["A"],"timeoutMs":0}' };
  const start = { ...openCall({ ...poll, id: undefined }), output_index: 3 };
  const done = { ...argsDone(poll), output_index: 3, call_id: undefined };
  const first = { ...openCall(readItem), output_index: 1 };
  for (const tail of [[done], [{ ...fnDelta(2, '{"runIds":'), output_index: 3 }, fnDelta(2, '["A"],"timeoutMs":0}')]]) {
    const { result } = await responseStream(first, argsDone(readItem), start, ...tail, completed());
    assert.deepEqual(result.toolCalls.map(c => c.rawArgs), [readItem.arguments, poll.arguments]);
  }
}));

test('Responses retains an index first paired with an ID on a delta', () => withFetch(async () => {
  const prefix = { ...fnDelta(2, writeItem.arguments.slice(0, -2)), output_index: 2 };
  const suffix = { type: prefix.type, output_index: 2, delta: writeItem.arguments.slice(-2) };
  const { result } = await responseStream(openCall(readItem), openCall(writeItem), prefix, suffix, completed());
  assert.equal(result.toolCalls[1].rawArgs, writeItem.arguments);
}));

test('Responses never assigns a new ID over a different ID at the same index', () => withFetch(async () => {
  const start = { ...openCall(writeItem), output_index: 2 };
  for (const id of [{ item_id: 'other' }, { call_id: 'other' }]) {
    const done = { type: 'response.function_call_arguments.done', ...id, output_index: 2, arguments: readItem.arguments };
    const { result } = await responseStream(start, done, completed());
    assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  }
}));

test('Responses refuses unresolved item ID conflicts on the same call', () => withFetch(async () => {
  const conflict = { ...argsDone(writeItem), item_id: 'other' };
  const { result } = await responseStream(openCall(writeItem), conflict, completed());
  assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  const collision = await responseStream(openCall(readItem), openCall({ ...writeItem, id: undefined }),
    { ...conflict, item_id: readItem.id }, fnDelta(1, readItem.arguments), completed());
  assert.equal(collision.result.toolCalls[0].rawArgs, readItem.arguments);
  assert.ok(srv.toolArgsRefusal(collision.result.toolCalls[1], collision.result.finishReason, 'turn')?.argsInvalid);
}));

test('Responses replaces ambiguous write arguments even when two missing fragments leave valid JSON', () => withFetch(async () => {
  const orphan = delta => ({ type: 'response.function_call_arguments.delta', delta });
  const start = [openCall(readItem), openCall(writeItem), fnDelta(2, '{"path":"a'), orphan('.bak'),
    fnDelta(2, '.txt","content":"Do '), orphan('not '), fnDelta(2, 'delete"}')];
  const done = { type: 'response.output_item.done', item: writeItem };
  for (const tail of [[argsDone(writeItem), done, completed(writeItem)], [completed(writeItem)], [done, completed()], [argsDone(writeItem), completed()]]) {
    const { result } = await responseStream(...start, ...tail);
    assert.equal(result.toolCalls[1].rawArgs, writeItem.arguments);
    assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  }
  for (const item of [{ ...writeItem, arguments: '{"path":' }, { ...writeItem, arguments: '{}' }, { ...writeItem, id: 'other' }]) {
    const { result } = await responseStream(...start, completed(item));
    assert.ok(srv.toolArgsRefusal(result.toolCalls[1], result.finishReason, 'turn')?.argsInvalid);
  }
}));

test('Responses routes anonymous arguments to the single remaining open call', () => withFetch(async () => {
  const delta = { type: 'response.function_call_arguments.delta', delta: writeItem.arguments };
  const done = { type: 'response.function_call_arguments.done', arguments: writeItem.arguments };
  for (const tail of [[delta, done], [delta], [done]]) {
    const { result } = await responseStream(openCall(readItem), argsDone(readItem), { ...fnDone(1), item: readItem },
      openCall(writeItem), ...tail, completed());
    assert.deepEqual(result.toolCalls.map(c => c.rawArgs), [readItem.arguments, writeItem.arguments]);
  }
}));

test('Responses confirms a provisional in_progress call only with matching successful output', () => withFetch(async () => {
  const start = status => [openCall(writeItem), argsDone(writeItem), { ...fnDone(2), item: { ...writeItem, status } }];
  const final = { ...writeItem, status: 'completed' };
  const { result } = await responseStream(...start('in_progress'), completed(final));
  assert.deepEqual(result.toolCalls, [{ id: final.call_id, name: final.name, rawArgs: final.arguments }]);
  for (const status of ['failed', 'cancelled', 'incomplete']) {
    assert.deepEqual((await responseStream(...start(status), completed(final))).result.toolCalls, []);
  }
  for (const item of [{ ...final, id: 'other' }, { ...final, arguments: '{"path":' }, { ...final, arguments: readItem.arguments }, { ...final, status: 'in_progress' }]) {
    assert.deepEqual((await responseStream(...start('in_progress'), completed(item))).result.toolCalls, []);
  }
}));

test('Responses formatting alone cannot reset the repeated edit guard', () => withFetch(async () => {
  const guard = srv.createLoopGuard('turn'), args = { path: 'note.txt', old_string: 'a', new_string: 'aa', replaceAll: true };
  for (let n = 1; n <= 5; n++) {
    const item = { ...fnItem(n, JSON.stringify(args)), name: 'file_edit' };
    const formatted = { ...item, arguments: JSON.stringify(Object.fromEntries(Object.entries(args).reverse()), null, 2) };
    const { result } = await responseStream({ ...fnAdded(n), item: { ...item, arguments: '' } }, fnDelta(n, item.arguments), completed(n === 5 ? formatted : item));
    const call = result.toolCalls[0];
    assert.equal(Boolean(guard.before(call, args).refusal), n === 5);
    assert.equal(call.rawArgs, item.arguments);
  }
}));

test('Responses arguments.done repairs missing fragments only on the identified call', () => withFetch(async () => {
  const done = { type: 'response.function_call_arguments.done', item_id: 'fc_1', arguments: GOOD_ARGS };
  for (const partial of [HOLE_ARGS, '{"task":"请']) {
    const start = [fnAdded(1, ''), fnDelta(1, partial), fnAdded(2, ''), done];
    const { result } = await responseStream(...start, completed());
    assert.deepEqual(result.toolCalls.map(c => c.rawArgs), [GOOD_ARGS, '{}']);
    const stray = await responseStream(...start, { ...done, item_id: 'unknown' }, completed());
    assert.deepEqual(stray.result.toolCalls.map(c => c.rawArgs), [GOOD_ARGS, '…']);
  }
}));

test('Responses skips unsuccessful final calls', () => withFetch(async () => {
  const item = { ...fnItem(1, '{"path":"notes"}'), name: 'file_delete' };
  for (const status of ['incomplete', 'failed', 'cancelled', 'in_progress']) {
    const final = completed(item);
    final.response.status = status;
    for (const end of [completed({ ...item, status }), final]) assert.deepEqual((await responseStream(end)).result.toolCalls, [], status);
  }
}));

test('Responses replays final reasoning before the call once, including signed or encrypted items', () => withFetch(async () => {
  const wire = srv.PROVIDER_WIRE_PROTOCOLS.responses;
  for (const extra of [{}, { signature: 'sig' }, { encrypted_content: 'enc' }]) {
    const item = { type: 'reasoning', id: 'r', summary: [], content: [{ type: 'reasoning_text', text: '先读' }], ...extra };
    const end = completed(item, fnItem(1, GOOD_ARGS));
    for (const prior of [[], [{ type: 'response.reasoning_text.delta', delta: '先' }, { type: 'response.output_item.done', item }]]) {
      const { result, events } = await responseStream(...prior, end);
      assert.equal(events.filter(e => e.type === 'thinking_delta').map(e => e.text).join(''), '先读');
      const fields = wire.assistantHistoryFields(result);
      assert.deepEqual(fields, wire.assistantHistoryFields(wire.decodeCompletion(end.response)));
      const input = srv.buildResponsesInputItems([{ role: 'assistant', ...fields, tool_calls: result.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.rawArgs } })) }]);
      assert.deepEqual(input.slice(0, 2).map(i => i.type), ['reasoning', 'function_call']);
      assert.equal(input[0].content[0].text, '先读');
    }
  }
}));

test('the whole arguments at the end of a Responses call count more than the pieces', () => withFetch(async () => {
  const args = async (...events) => (await runCase({ body: RESP_BODY_TOOLS, steps: [{ sse: sse(...events, completed()) }] })).result.toolCalls.map(call => call.rawArgs);
  const holed = [fnAdded(1, ''), fnDelta(1, '{"task":"请'), fnDelta(1, '删除"}')];
  assert.deepEqual(await args(...holed, fnDone(1, GOOD_ARGS)), [GOOD_ARGS]);
  assert.deepEqual(await args(...holed, fnAdded(2, ''), fnDelta(2, '{}'), fnDone(1, GOOD_ARGS), fnDone(2, '{}')), [GOOD_ARGS, '{}']);
  // a gateway that mixes up the ids of the items: the call_id says whose arguments they are
  assert.deepEqual(await args(fnAdded(1, ''), fnAdded(2, ''), { type: 'response.output_item.done', item: { ...fnItem(1, GOOD_ARGS), id: 'fc_2' } }, { type: 'response.output_item.done', item: { ...fnItem(2, '{"n":2}'), id: 'fc_1' } }), [GOOD_ARGS, '{"n":2}']);
  // an end that says less than the pieces, or that belongs to another call, changes nothing
  for (const end of ['', '{}', '{"task":', fnDone(1, GOOD_ARGS, 'call_other')]) assert.deepEqual(await args(...holed, typeof end === 'string' ? fnDone(1, end) : end), [HOLE_ARGS]);
}));

test('a piece in the middle that cannot be read: no tool runs with what is left, and an answer does not count as whole', () => withFetch(async () => {
  const { chat, responses, anthropic } = srv.PROVIDER_WIRE_PROTOCOLS;
  const block = (type, more) => ({ type: 'content_block_' + type, index: 0, ...more });
  const cases = {
    chat: { protocol: chat, call: [tc(0, 'c1', 'todo_write', '{"task":"请'), tc(0, undefined, undefined, '删除"}')], end: ['[DONE]'],
      text: ['请', '删除'].map(content => ({ choices: [{ delta: { content } }] })) },
    responses: { protocol: responses, call: [fnAdded(1, ''), fnDelta(1, '{"task":"请'), fnDelta(1, '删除"}')], end: [completed()],
      text: ['请', '删除'].map(delta => ({ type: 'response.output_text.delta', delta })) },
    anthropic: { protocol: anthropic, call: [block('start', { content_block: { type: 'tool_use', id: 't1', name: 'todo_write' } }), ...['{"task":"请', '删除"}'].map(partial_json => block('delta', { delta: { type: 'input_json_delta', partial_json } }))], end: [{ type: 'message_stop' }],
      text: [block('start', { content_block: { type: 'text', text: '' } }), ...['请', '删除'].map(text => block('delta', { delta: { type: 'text_delta', text } }))] },
  };
  for (const [name, { protocol, call, text, end }] of Object.entries(cases)) {
    const run = (list, piece, tail = end) => runCase({ body: { model: 'm', messages: [], stream: true }, protocol, steps: [{ sse: sse(...list.slice(0, -1), piece, list.at(-1), ...tail) }] });
    const used = await run(call, '{"choices":[{"delta":{"con');
    assert.deepEqual([used.result.httpError, used.result.toolCalls.length], [undefined, 1], name);
    assert.throws(() => JSON.parse(used.result.toolCalls[0].rawArgs), name + ': the call is turned down as incomplete, and the model can ask again');
    const said = await run(text, '{"choices":[{"delta":{"con');
    assert.deepEqual([said.result.text, srv.providerCallIsTransient(said.result)], ['请删除', false], name);
    assert.match(said.result.httpError, /^stream ended unexpectedly/, name);
    // no piece of the answer: a word that keeps the line open, a count that is no JSON
    assert.ok((await run(text, '{"choices":[{"delta":{"content":"勿"}}],"usage":{"prompt_tokens":NaN}}')).result.httpError, name + ': a word beside the count');
    for (const other of ['ping', 'null', '{"choices":[],"usage":{"prompt_tokens":NaN}}']) {
      assert.equal((await run(text, other)).result.httpError, undefined, name + ' ' + other);
      assert.equal((await run(call, other)).result.toolCalls[0].rawArgs, HOLE_ARGS, name + ' ' + other);
    }
  }
  // After the reason why it ended nothing of an answer follows.
  const ended = { chat: [chat, { choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] }], anthropic: [anthropic, cases.anthropic.text[0], cases.anthropic.text[1], { type: 'message_delta', delta: { stop_reason: 'end_turn' } }] };
  for (const [name, [protocol, ...list]] of Object.entries(ended)) assert.equal((await runCase({ body: { model: 'm', messages: [], stream: true }, protocol, steps: [{ sse: sse(...list, '{"choi') }] })).result.httpError, undefined, name);
  // The connection ends inside the last piece. After a finish_reason nothing is missing; before the first word the request may go out again.
  const cutAfter = await runCase({ body: CHAT_BODY, steps: [{ sse: sse({ choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] }) + 'data: {"choi' }] });
  assert.deepEqual([cutAfter.result.text, cutAfter.result.httpError], ['好', undefined]);
  assert.equal(srv.providerCallIsTransient((await runCase({ body: CHAT_BODY, steps: [{ sse: 'data: {"choi' }] })).result), true);
}));

test('Chat refuses joined write fragments when a damaged event also carries usage', () => withFetch(async () => {
  const first = tc(undefined, 'c', 'file_write', '{"path":"n.txt","content":"Do '), last = tc(0, undefined, undefined, 'delete"}');
  for (const tail of ['"tool_calls":[{"index":0,"function":{"arguments":', '"content":', '"reasoning_content":']) {
    const broken = '{"usage":{"prompt_tokens":500},"choices":[{"delta":{' + tail;
    const { result } = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ chunk: 5, sse: sse(first, broken, last, '[DONE]') }] });
    assert.equal(result.toolCalls.length, 1);
    assert.ok(srv.toolArgsRefusal(result.toolCalls[0], result.finishReason, 'turn')?.argsInvalid);
  }
}));

test('Chat refuses a write when a fragment loses its opening brace', () => withFetch(async () => {
  const first = tc(undefined, 'c', 'file_write', '{"path":"note.txt","content":"Do '), last = tc(0, undefined, undefined, 'delete"}');
  const middle = JSON.stringify(tc(0, undefined, undefined, 'not '));
  const run = async part => (await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse(first, part, last, '[DONE]') }] })).result;
  assert.equal(JSON.parse((await run(middle)).toolCalls[0].rawArgs).content, 'Do not delete');
  const damaged = await run(middle.slice(1));
  assert.ok(srv.toolArgsRefusal(damaged.toolCalls[0], damaged.finishReason, 'turn')?.argsInvalid);
}));

test('a broken middle record in the final SSE buffer still invalidates the call', () => withFetch(async () => {
  const records = sse(tc(0, 'c', 'file_write', '{"content":"请'), '{"choices":[', tc(0, undefined, undefined, '删除"}'), '[DONE]').trimEnd().replaceAll('\n\n', '\n');
  for (const tail of ['', '\n', '\n\n']) {
    const { result } = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: records + tail }] });
    assert.throws(() => JSON.parse(result.toolCalls[0].rawArgs), SyntaxError);
  }
}));

test('Responses replays a final-only hosted search unless a message follows it', () => withFetch(async () => {
  const search = { type: 'web_search_call', id: 'ws', status: 'completed', action: { type: 'search', query: 'forecast' } };
  const message = text => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
  for (const answer of ['', 'Rain']) {
    const { result, events } = await responseStream(completed(message('Checking the forecast.'), search, ...(answer ? [message(answer)] : [])));
    assert.deepEqual([result.text, result.serverSearchInline], [answer, answer ? true : undefined]);
    assert.equal(events.filter(e => e.type === 'assistant_delta').map(e => e.text).join(''), answer);
    assert.deepEqual(result.toolCalls.map(c => [c.serverSide, c.item, JSON.parse(c.rawArgs).query]), [[true, search, 'forecast']]);
  }
  const next = { ...search, id: 'next' };
  const { result } = await responseStream({ type: 'response.output_item.added', item: search },
    { type: 'response.output_item.done', item: search }, completed(search, message('Checking again.'), next));
  assert.deepEqual([result.text, result.serverSearchInline, result.toolCalls.map(c => c.id)], ['', undefined, ['ws', 'next']]);
  for (const prefix of ['Rain', 'Checking. Ra', 'Checking. Rain']) {
    const mixed = await responseStream({ type: 'response.output_text.delta', delta: prefix },
      completed(message('Checking. '), search, message('Rain')));
    assert.deepEqual([mixed.result.text, mixed.result.serverSearchInline], [prefix === 'Rain' ? 'Rain' : 'Checking. Rain', true]);
  }
}));

test('Responses completes the message containing the prefix across a hosted search', () => withFetch(async () => {
  const message = (id, text) => ({ type: 'message', id, content: [{ type: 'output_text', text }] });
  const search = { type: 'web_search_call', id: 'ws', status: 'completed' };
  const run = (identity, answer) => responseStream({ type: 'response.output_text.delta', ...identity, delta: 'No ' },
    completed(message('m1', 'No update yet. '), search, message('m2', answer)));
  for (const [identity, answer, expected] of [
    [{ item_id: 'm1' }, 'rain tomorrow.', 'No update yet. rain tomorrow.'],
    [{}, 'rain tomorrow.', 'No update yet. rain tomorrow.'],
    [{ output_index: 0 }, 'No rain.', 'No update yet. No rain.'],
    [{ item_id: 'm2' }, 'No rain.', 'No rain.'],
  ]) {
    const { result, events } = await run(identity, answer);
    assert.deepEqual([result.text, result.serverSearchInline], [expected, true]);
    assert.deepEqual(events.filter(e => e.type === 'assistant_delta').map(e => e.text), ['No ', expected.slice(3)]);
  }
  for (const identity of [{}, { item_id: 'missing' }, { item_id: 'm1', output_index: 2 }]) {
    const { result } = await run(identity, 'No rain.');
    assert.deepEqual([result.text, result.serverSearchInline, result.finishReason], ['No ', undefined, 'error']);
    assert.ok(result.httpError);
  }
}));

for (const [before, suffix] of [['Proceed. ', ''], ['Checking. ', ' Only on a copy.']]) {
  test('Responses matches the streamed hosted search answer ' + (suffix ? 'to recover its qualification' : 'without repeating it'), () => withFetch(async () => {
    const message = (id, text) => ({ type: 'message', id, content: [{ type: 'output_text', text }] });
    const item = { type: 'web_search_call', id: 'ws', status: 'completed' };
    const answer = message('m2', 'Proceed.' + suffix), full = [message('m1', before), item, answer];
    for (const [identity, output] of [[{ item_id: 'm2', output_index: 2 }, full], [{ item_id: 'm2' }, full],
      [{ output_index: 2 }, full], [{ item_id: 'm2', output_index: 2 }, [answer]],
      [{ item_id: 'm2' }, [...full, message('m3', 'Proceed.')]]]) {
      const { result, events } = await responseStream({ type: 'response.output_item.added', output_index: 1, item },
        { type: 'response.output_item.done', output_index: 1, item }, { type: 'response.output_text.delta', ...identity, delta: 'Proceed.' },
        completed(...output));
      assert.deepEqual([result.text, result.serverSearchInline], ['Proceed.' + suffix, true]);
      assert.deepEqual(events.filter(e => e.type === 'assistant_delta').map(e => e.text), ['Proceed.', suffix].filter(Boolean));
    }
  }));
}

test('Responses adopts the hosted search ID at its opening index exactly once', () => withFetch(async () => {
  const search = { type: 'web_search_call', id: 'ws', status: 'completed', action: { query: 'forecast' } };
  const open = { type: 'response.output_item.added', output_index: 0, item: { type: search.type, status: 'in_progress' } };
  const done = { type: 'response.output_item.done', output_index: 0, item: search };
  for (const tail of [[done, completed(search)], [completed(search)]]) {
    const { result } = await responseStream(open, ...tail);
    assert.deepEqual(result.toolCalls.map(c => [c.id, c.item, JSON.parse(c.rawArgs).query]), [['ws', search, 'forecast']]);
  }
  const anonymous = { ...search, id: undefined };
  const { result } = await responseStream({ ...open, output_index: undefined },
    { ...done, output_index: undefined, item: anonymous }, completed(anonymous));
  assert.deepEqual(result.toolCalls.map(c => JSON.parse(c.rawArgs).query), ['forecast']);
  const named = await responseStream({ ...open, item: { ...open.item, id: search.id } },
    { ...done, output_index: undefined, item: anonymous }, completed());
  assert.deepEqual(named.result.toolCalls.map(c => [c.id, JSON.parse(c.rawArgs).query]), [['ws', 'forecast']]);
  const other = { ...search, id: 'ws2' };
  const parallel = await responseStream(open, { ...open, output_index: 1 }, { ...done, output_index: 1, item: other }, done, completed(search, other));
  assert.deepEqual(parallel.result.toolCalls.map(c => c.item), [search, other]);
}));

test('Responses recovers a final-only answer ordered after the streamed hosted search', () => withFetch(async () => {
  const search = { type: 'web_search_call', id: 'ws', status: 'completed' };
  const message = text => ({ type: 'message', content: [{ type: 'output_text', text }] });
  const run = (...output) => responseStream({ type: 'response.output_item.added', item: { ...search, status: 'in_progress' } },
    { type: 'response.output_item.done', item: search }, completed(...output));
  const answer = message('answer');
  for (const items of [[search, answer], [message('before'), search, answer]]) {
    const { result, events } = await run(...items);
    assert.deepEqual([result.text, result.serverSearchInline, events.filter(e => e.type === 'assistant_delta').map(e => e.text)], ['answer', true, ['answer']]);
  }
  for (const items of [[answer, search], [{ ...search, id: 'other' }, answer], [answer]]) {
    const { result } = await run(...items);
    assert.deepEqual([result.text, result.serverSearchInline], ['', undefined]);
  }
}));

test('a Responses gateway that streams nothing, or not the end: the rest is taken from the last event', () => withFetch(async () => {
  const said = (...content) => ({ type: 'message', id: 'm', content });
  const words = text => ({ type: 'output_text', text }), delta = piece => ({ type: 'response.output_text.delta', delta: piece });
  const run = async (...events) => { const r = await runCase({ body: RESP_BODY_TOOLS, steps: [{ sse: sse(...events) }] }); return { ...r.result, shown: r.events.filter(e => e.type === 'assistant_delta').map(e => e.text) }; };
  let r = await run(completed(said(words('你'), words('好')), fnItem(1, GOOD_ARGS)));
  assert.deepEqual([r.text, r.shown, r.finishReason, r.toolCalls], ['你好', ['你好'], 'stop', [{ id: 'call_1', name: 'todo_write', rawArgs: GOOD_ARGS }]]);
  r = await run(delta('你'), completed(said(words('你好'))));
  assert.deepEqual([r.text, r.shown], ['你好', ['你', '好']]);
  r = await run(completed(said({ type: 'refusal', refusal: '不能' })));
  assert.deepEqual([r.text, r.finishReason], ['不能', 'content_filter']);
  // a call that was opened, and whose arguments come only at the end
  r = await run(fnAdded(1, ''), completed(fnItem(1, GOOD_ARGS)));
  assert.deepEqual(r.toolCalls.map(call => [call.id, call.rawArgs]), [['call_1', GOOD_ARGS]]);
  // a search by the service was streamed: words that only the end has may have come before it, so it goes back to the service as before
  const search = { type: 'web_search_call', id: 'ws' };
  r = await run({ type: 'response.output_item.added', item: search }, { type: 'response.output_item.done', item: search }, completed(said(words('搜一下')), search));
  assert.deepEqual([r.text, r.serverSearchInline, r.toolCalls.map(call => call.serverSide)], ['', undefined, [true]]);
  r = await run({ type: 'response.output_item.added', item: search }, delta('Do this'), completed(search, said(words('Do this only on a copy.'))));
  assert.deepEqual([r.text, r.shown, r.serverSearchInline], ['Do this only on a copy.', ['Do this', ' only on a copy.'], true]);
  // what has been streamed is not said twice, whatever the last event makes of it
  for (const last of [completed(said(words('你好'))), completed(said(words('你'))), completed(said(words(' 你好 '))), completed()]) {
    r = await run(delta('你'), delta('好'), fnAdded(1, ''), fnDelta(1, GOOD_ARGS), last.response.output.length ? completed(...last.response.output, { ...fnItem(9, HOLE_ARGS) }) : last);
    assert.deepEqual([r.text, r.shown, r.toolCalls.map(call => call.rawArgs)], ['你好', ['你', '好'], [GOOD_ARGS]]);
  }
}));

test('late explicit Chat IDs settle provisional indices before arguments are assigned', () => withFetch(async () => {
  const wait = '{"runIds":["A"],"timeoutMs":0}', read = '{"path":"note.txt"}';
  for (const tail of [[tc(0, 'b', 'wait_agents'), tc(1, 'a', undefined, read)], [tc(1, 'a'), tc(0, 'b', 'wait_agents'), tc(1, undefined, undefined, read)]]) {
    const { result } = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse(tc(undefined, 'a', 'file_read'), tc(0, undefined, undefined, wait), ...tail, '[DONE]') }] });
    assert.deepEqual(result.toolCalls.map(c => [c.id, c.name, c.rawArgs]), [['a', 'file_read', read], ['b', 'wait_agents', wait]]);
  }
  const { result } = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse(tc(undefined, 'a', 'file_read'), tc(0, undefined, undefined, '{"path":'), tc(undefined, 'a', undefined, '"note.txt"}'), '[DONE]') }] });
  assert.equal(result.toolCalls[0].rawArgs, read);
  const mixed = await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse(tc(undefined, 'a', 'file_read'), tc(0, undefined, undefined, '{"path":"'), tc(undefined, 'a', undefined, 'note'), tc(0, undefined, undefined, '.txt"}'), tc(0, 'a'), '[DONE]') }] });
  assert.equal(mixed.result.toolCalls[0].rawArgs, read);
}));

test('a call whose first piece has no index gets the arguments that come with one', () => withFetch(async () => {
  const calls = async (...pieces) => (await runCase({ body: CHAT_BODY_TOOLS, steps: [{ sse: sse(...pieces, '[DONE]') }] })).result.toolCalls.map(call => [call.id, call.rawArgs]);
  const open = id => tc(undefined, id, 'wait_agents'), rest = (index, args) => tc(index, undefined, undefined, args);
  assert.deepEqual(await calls(open('a'), rest(0, '{"runIds":["A"],'), rest(0, '"timeoutMs":0}')), [['a', '{"runIds":["A"],"timeoutMs":0}']]);
  assert.deepEqual(await calls(open('a'), rest(0, '{"n":1}'), open('b'), rest(1, '{"n":2}')), [['a', '{"n":1}'], ['b', '{"n":2}']]);
  assert.deepEqual(await calls(open('a'), rest(1, '{"n":2}'), tc(1, 'b', 'wait_agents')), [['a', '{}'], ['b', '{"n":2}']], 'the place counts, not who still waits');
  for (const order of [[0, 1], [1, 0]]) assert.deepEqual(await calls(open('a'), open('b'), ...order.map(n => rest(n, `{"n":${n + 1}}`))), [['a', '{"n":1}'], ['b', '{"n":2}']]);
}));

test('还没有任何输出就断的流可以重试;网页 / 标错类型的 JSON 认得出', () => withFetch(async () => {
  for (const [body, name] of [[CHAT_BODY, 'chat'], [RESP_BODY, 'responses']]) {
    const empty = await runCase({ body, steps: [{ sse: ': keepalive\n\n' }] });
    assert.equal(srv.providerCallIsTransient(empty.result), true, name + ':空流');
  }
  const cut = await runCase({ body: CHAT_BODY, steps: [CASES['chat.truncated.no-done-no-finish'].steps[0]] });
  assert.equal(srv.providerCallIsTransient(cut.result), false, '已经吐过字:不重放');
  const thought = await runCase({ body: CHAT_BODY, steps: [{ sse: sse({ choices: [{ delta: { reasoning_content: '想' } }] }, { error: { type: 'rate_limit_exceeded', message: 'slow' } }) }] });
  assert.equal(srv.providerCallIsTransient(thought.result), false, '思考已经显示:不重放');
  // A search by the service only reads. It broke before the first word, so the request goes out again by itself; a turn that ends there would search again, too.
  const searched = await runCase({ body: RESP_BODY, steps: [{ sse: sse(...['added', 'done'].map(state => ({ type: 'response.output_item.' + state, item: { type: 'web_search_call', id: 'ws', status: 'completed' } })), { type: 'error', code: 'server_error', message: 'x' }) }] });
  assert.deepEqual([searched.result.toolCalls.map(call => call.serverSide), srv.providerCallIsTransient(searched.result)], [[true], true]);
  const html = '<!DOCTYPE html><html><body>portal</body></html>';
  for (const step of [{ status: 200, text: html, headers: { 'content-type': 'text/html; charset=utf-8' } }, { status: 200, text: html, headers: { 'content-type': 'text/plain' } }]) {
    const page = await runCase({ body: CHAT_BODY, steps: [step] });
    assert.match(page.result.httpError, /returned a web page .*check the Base URL/);
    assert.equal(srv.providerCallIsTransient(page.result), false);
  }
  const plain = await runCase({ body: CHAT_BODY, steps: [{ status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '正文' } }] }), headers: { 'content-type': 'text/plain' } }] });
  assert.deepEqual([plain.result.text, plain.result.httpError], ['正文', undefined], 'content-type 标错的 JSON 照样读');
}));

test('拒答与正文开头的 <think> 段', () => withFetch(async () => {
  const streams = [
    [CHAT_BODY, sse({ choices: [{ delta: { refusal: '不能' } }] }, { choices: [{ delta: { refusal: '帮你' }, finish_reason: 'stop' }] }, '[DONE]')],
    [RESP_BODY, sse({ type: 'response.refusal.delta', delta: '不能' }, { type: 'response.refusal.delta', delta: '帮你' }, { type: 'response.completed', response: {} })],
  ];
  for (const [body, payload] of streams) {
    const r = await runCase({ body, steps: [{ sse: payload }] });
    assert.deepEqual([r.result.text, r.result.finishReason], ['不能帮你', 'content_filter']);
  }
  const refused = await runCase({ body: CHAT_BODY, steps: [{ jsonResponse: { choices: [{ finish_reason: 'stop', message: { content: null, refusal: '不能' } }] } }] });
  assert.deepEqual([refused.result.text, refused.result.finishReason], ['不能', 'content_filter']);
  const parts = list => sse(...list.map(content => ({ choices: [{ delta: { content } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]');
  for (const list of [['<think>想一想</think>\n\n答'], ['<th', 'ink>想', '一想</thi', 'nk>\n', '\n答'], [...'<think>想一想</think>\n\n答']]) {
    const r = await runCase({ body: CHAT_BODY, steps: [{ sse: parts(list) }] });
    assert.deepEqual([r.result.reasoning, r.result.text], ['想一想', '答'], JSON.stringify(list));
    assert.deepEqual(srv.PROVIDER_WIRE_PROTOCOLS.chat.assistantHistoryFields(r.result), { reasoning_content: '想一想', reasoningInline: true }, '记着它原来写在正文里,下一次照原样放回正文(MiniMax 等在工具循环里要看到)');
  }
  const cutThought = await runCase({ body: CHAT_BODY, steps: [{ sse: parts(['<think>还没想完']) }] });
  assert.deepEqual([cutThought.result.reasoning, cutThought.result.text], ['还没想完', '']);
  for (const said of ['用 <think> 标签包住', '<thinner>', '<th', '先说 <think>x</think>']) {
    const r = await runCase({ body: CHAT_BODY, steps: [{ sse: parts([said]) }] });
    assert.deepEqual([r.result.reasoning, r.result.text], ['', said], '只认开头那一段');
  }
  const whole = await runCase({ body: CHAT_BODY, steps: [{ jsonResponse: { choices: [{ finish_reason: 'stop', message: { content: '<think>想</think>答' } }] } }] });
  assert.deepEqual([whole.result.reasoning, whole.result.text], ['想', '答']);
}));

test('打开思考项不算输出:之后只有心跳的长思考不会被空闲看门狗掐掉', () => withFetch(async () => {
  const beat = ': ping\n\n'.repeat(4);
  const cases = [
    [RESP_BODY, undefined, { type: 'response.output_item.added', item: { type: 'reasoning', id: 'rs_1' } }, { type: 'response.output_item.added', item: { type: 'message', id: 'm_1' } }],
    [{ model: 'm', messages: [], stream: true }, srv.PROVIDER_WIRE_PROTOCOLS.anthropic, { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
  ];
  for (const [body, protocol, thinking, output] of cases) {
    const count = opening => runCase({ body, protocol, countTouches: true, steps: [{ chunk: 4, sse: sse(opening) + beat }] });
    assert.ok(await count(thinking) > await count(output) + 4, JSON.stringify(thinking));
  }
}));

test('an attempt carrying protected media can prohibit internal HTTP 400 compatibility replay', async () => {
  const realFetch = global.fetch;
  try {
    const r = await runCase({ ...CASES['error.400.stream-options-retry'], allowCompatibilityRetry: false });
    assert.equal(r.fetches.length, 1);
    assert.equal(r.unusedSteps, 1);
    assert.match(r.result.httpError, /^HTTP 400.*stream_options/);
  } finally { global.fetch = realFetch; }
});

test('Anthropic cache field errors with tool_result paths preserve tools, stay bounded, and honor the replay gate', async () => {
  const realFetch = global.fetch;
  const wire = srv.PROVIDER_WIRE_PROTOCOLS.anthropic;
  const body = wire.encodeMessages({ model: 'claude-sonnet-5-5', stream: true, hasTools: true, messages: [
    { role: 'system', content: 'S' }, { role: 'user', content: 'U' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'toolu_probe', type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'toolu_probe', content: 'OK' },
  ] });
  wire.applyTools(body, [{ type: 'function', function: { name: 'file_read', parameters: { type: 'object', properties: {} } } }]);
  const rejected = { status: 400, text: 'messages.2.content.0.tool_result.cache_control: extra inputs are not permitted' };
  const { messageEvents } = require('../lib/fake-anthropic-provider');
  const success = { sse: messageEvents({ text: 'OK', usage: { input_tokens: 2, cache_read_input_tokens: 5424, output_tokens: 4 } }).map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') };
  try {
    const result = await runCase({ body, protocol: wire, steps: [rejected, success] });
    assert.equal(result.result.text, 'OK');
    assert.equal(result.fetches.length, 2);
    const retry = JSON.parse(result.fetches[1].body);
    assert.deepEqual(retry.tools, body.tools);
    assert.ok(!JSON.stringify(retry).includes('cache_control'));
    assert.equal(result.usages.length, 1);
    assert.equal(result.usages[0].prompt_tokens, 5426);
    const gated = await runCase({ body, protocol: wire, allowCompatibilityRetry: false, steps: [rejected, success] });
    assert.equal(gated.fetches.length, 1);
    const repeated = await runCase({ body, protocol: wire, steps: [rejected, rejected] });
    assert.equal(repeated.fetches.length, 2, 'repeated rejection cannot cause a third request');
    assert.match(repeated.result.httpError, /HTTP 400/);
    const overflow = await runCase({ body, protocol: wire, steps: [{ status: 400, text: 'context_length_exceeded: maximum context length in tool_result.cache_control' }] });
    assert.equal(overflow.fetches.length, 1);
    assert.equal(overflow.result.contextOverflow, true);
  } finally { global.fetch = realFetch; }
});

process.on('exit', () => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } });

test('idle progress ignores SSE keepalive, ping and empty deltas after the first output but includes tool arguments', async () => {
  const realFetch = global.fetch;
  try {
    const count = (body, payload) => runCase({ body, countTouches: true, steps: [{ chunk: 3, sse: payload }] });
    const idle = ': ping\n\n' + sse({ type: 'ping' }, { choices: [{ delta: { content: '' } }] });
    const cases = [
      [CHAT_BODY, { choices: [{ delta: { content: 'x' } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'x' } }] } }] }],
      [RESP_BODY, { type: 'response.output_text.delta', delta: 'x' }, { type: 'response.function_call_arguments.delta', delta: 'x' }],
    ];
    for (const [body, text, tool] of cases) {
      assert.ok(await count(body, idle) > 1, 'heartbeats count while the request is queued');
      const base = await count(body, sse(text));
      assert.equal(await count(body, sse(text) + idle), base);
      assert.equal(await count(body, sse(text, tool)), base + 1);
    }
  } finally { global.fetch = realFetch; }
});
