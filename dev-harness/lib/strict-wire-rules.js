'use strict';
// 三种线协议的严格假服务商:按各家公开的规则校验整份请求,不合规就用各家自己的说法回 400;合规就按那一家的习惯形状回话(思考、签名、编号长短)。
// 给「同一条线程在三种协议之间来回切」的件用(protocol-switch-matrix.e2e)。规则出处写在每条旁边;拿不准的不写进来。
//   POST /<flavor>/v1/chat/completions | /<flavor>/v1/responses | /<flavor>/v1/messages
const http = require('http');
const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const json = text => { try { return JSON.parse(text); } catch { return undefined; } };
const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => p.text || p.thinking || (p.image_url || p.source ? '[image]' : '') || textOf(p.content)).join('\n') : '');

// Gemini 的工具参数结构:只认 OpenAPI 子集里的词,每一处都要有 type(不能是数组),枚举只许是非空字符串,必填的必须真有这个字段。
const GOOGLE_SCHEMA_KEYS = new Set(['type', 'format', 'title', 'description', 'nullable', 'default', 'items', 'minItems', 'maxItems', 'enum', 'properties', 'propertyOrdering', 'required', 'minProperties', 'maxProperties', 'minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'example', 'anyOf']);
function googleSchemaProblem(schema, at) {
  const odd = Object.keys(schema).find(key => !GOOGLE_SCHEMA_KEYS.has(key));
  if (odd) return `Invalid JSON payload received. Unknown name "${odd}" at '${at}': Cannot find field.`;
  if (typeof schema.type !== 'string' && !schema.anyOf) return `Invalid value at '${at}.type' (type.googleapis.com/google.ai.generativelanguage.v1beta.Type)`;
  if (schema.enum && (schema.type !== 'string' || schema.enum.some(v => typeof v !== 'string' || !v))) return `GenerateContentRequest.${at}.enum[0]: cannot be empty`;
  if (schema.type === 'array' && !schema.items) return `GenerateContentRequest.${at}.items: missing field.`;
  const lost = (schema.required || []).find(name => !(name in (schema.properties || {})));
  if (lost) return `GenerateContentRequest.${at}.required[0]: property is not defined`;
  for (const [i, child] of Object.values(schema.properties || {}).entries()) { const said = googleSchemaProblem(child, `${at}.properties[${i}].value`); if (said) return said; }
  return schema.items ? googleSchemaProblem(schema.items, at + '.items') : '';
}
// ── Chat Completions ──
function chatProblem(body, flavor) {
  const rows = body.messages || [], bad = message => message;
  // 不收别家编号的工具记录,又不说是哪里:自己给的编号都以 call_ 开头加四位数字
  if (flavor === 'vague') return rows.some(m => m.role === 'tool' && !/^call_\d{4}$/.test(m.tool_call_id)) ? 'Request contains an invalid argument.' : '';
  if (flavor === 'google') for (const [i, tool] of (body.tools || []).entries()) { const said = googleSchemaProblem(tool.function.parameters || { type: 'object' }, `tools[0].function_declarations[${i}].parameters`); if (said) return said; }
  let open = null;                                  // 还没答完的一批调用
  let lastUser = -1; rows.forEach((m, i) => { if (m.role === 'user') lastUser = i; });
  for (const [i, m] of rows.entries()) {
    const at = `messages[${i}]`;
    if (open && open.size && m.role !== 'tool') return bad(`An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id'. The following tool_call_ids did not have response messages: ${[...open].join(', ')}`);
    if (m.role === 'tool') {
      if (!open || !open.delete(m.tool_call_id)) return bad(`Invalid parameter: messages with role 'tool' must be a response to a preceeding message with 'tool_calls'.`);
      if (typeof m.content !== 'string' && !Array.isArray(m.content)) return bad(`Invalid type for '${at}.content'.`);
      continue;
    }
    open = null;
    const calls = m.tool_calls || [];
    if (m.role === 'assistant') {
      const allowed = ['role', 'content', 'name', 'tool_calls', 'refusal', ...({ kimi: ['reasoning_content'], google: ['extra_content'], long: ['reasoning_content'] }[flavor] || [])];
      const extra = Object.keys(m).find(key => !allowed.includes(key));   // Groq / OpenAI:「property 'reasoning_content' is unsupported」
      if (extra) return bad(`'messages.${i}' : for 'role:assistant' the following must be satisfied[('messages.${i}' : property '${extra}' is unsupported)]`);
      if (!calls.length && !textOf(m.content).trim()) return bad(flavor === 'google' ? 'Request contains an invalid argument.' : 'Client specified an invalid argument: Each message must have at least one content element.');   // Google 不说原因;xAI 的说法
      if (flavor === 'kimi' && body.reasoning_effort && calls.length && !m.reasoning_content) return bad(`thinking is enabled but reasoning_content is missing in assistant tool call message at index ${i}`);
    } else if (!textOf(m.content).trim() && !Array.isArray(m.content)) return bad('Request contains an invalid argument.');
    for (const [j, call] of calls.entries()) {
      const keys = Object.keys(call).filter(key => !['id', 'type', 'function', 'index', ...(flavor === 'google' ? ['extra_content'] : [])].includes(key));
      if (keys.length) return bad(`Unknown parameter: '${at}.tool_calls[${j}].${keys[0]}'.`);
      if (flavor === 'mistral') { if (!/^[A-Za-z0-9]{9}$/.test(call.id)) return bad(`Tool call id was ${call.id} but must be a-z, A-Z, 0-9, with a length of 9.`); }
      else if (String(call.id).length > 40 && flavor !== 'long') return bad(`Invalid '${at}.tool_calls[${j}].id': string too long. Expected a string with maximum length 40, but got a string with length ${call.id.length} instead.`);
      if (!NAME.test(call.function?.name || '')) return bad(flavor === 'google' ? 'Request contains an invalid argument.' : `Invalid '${at}.tool_calls[${j}].function.name': string does not match pattern. Expected a string that matches the pattern '^[a-zA-Z0-9_-]+$'.`);
      if (!isObj(json(call.function?.arguments))) return bad(`Invalid '${at}.tool_calls[${j}].function.arguments': must be a JSON object.`);
    }
    // Gemini 3:这一回合(最后一条用户消息之后)的每一步,第一个函数调用必须带着它自己给的签名。
    if (flavor === 'google' && calls.length && i > lastUser && !calls[0].extra_content?.google?.thought_signature) return bad(`Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly. Function call default_api:${calls[0].function?.name}, position ${i}.`);
    if (calls.length) { if (new Set(calls.map(c => c.id)).size !== calls.length) return bad('Duplicate tool call id'); open = new Set(calls.map(c => c.id)); }
  }
  return open && open.size ? 'tool results missing' : '';
}
// ── Responses ──
function responsesProblem(body, flavor) {
  const calls = new Set(), answered = new Set();
  for (const [i, item] of (Array.isArray(body.input) ? body.input : []).entries()) {
    const at = `input[${i}]`;
    if (item.type === 'reasoning') {
      if (flavor === 'openai' && !Array.isArray(item.summary)) return `Missing required parameter: '${at}.summary'.`;
    } else if (item.type === 'message') {
      const want = item.role === 'assistant' ? ['output_text', 'refusal'] : ['input_text', 'input_image', 'input_file'];
      if (!Array.isArray(item.content) || !item.content.length) return `Invalid '${at}.content': empty array. Expected an array with minimum length 1.`;
      const odd = item.content.find(part => !want.includes(part.type));
      if (odd) return `Invalid value: '${odd.type}'. Supported values are: ${want.map(v => `'${v}'`).join(', ')}.`;
    } else if (item.type === 'function_call') {
      if (String(item.call_id).length > 64 && flavor !== 'long') return `Invalid '${at}.call_id': string too long. Expected a string with maximum length 64, but got a string with length ${item.call_id.length} instead.`;
      if (!NAME.test(item.name || '')) return `Invalid '${at}.name': string does not match pattern. Expected a string that matches the pattern '^[a-zA-Z0-9_-]+$'.`;
      if (!isObj(json(item.arguments))) return `Invalid '${at}.arguments'.`;
      calls.add(item.call_id);
    } else if (item.type === 'function_call_output') {
      if (!calls.has(item.call_id)) return `No tool call found for function call output with call_id ${item.call_id}.`;
      if (typeof item.output !== 'string' && !Array.isArray(item.output)) return `Invalid type for '${at}.output'.`;
      answered.add(item.call_id);
    } else if (item.type !== 'web_search_call') return `Invalid value: '${item.type}'.`;
  }
  const lost = [...calls].find(id => !answered.has(id));
  return lost ? `No tool output found for function call ${lost}.` : '';
}
// ── Messages ──
function messagesProblem(body, flavor) {
  const rows = body.messages || [];
  if (!rows.length || rows[0].role !== 'user') return 'messages: first message must use the "user" role';
  let waiting = []; const used = new Set();
  const thinkingOn = body.thinking && !['disabled', 'between_tools'].includes(body.thinking.type);
  const lastAssistant = rows.findLastIndex(m => m.role === 'assistant');
  for (const [i, m] of rows.entries()) {
    if (i && rows[i - 1].role === m.role) return `messages: roles must alternate between "user" and "assistant", but found multiple "${m.role}" roles in a row`;
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    if (!blocks.length) return `messages.${i}: all messages must have non-empty content except for the optional final assistant message`;
    if (m.role === 'user') {
      const got = blocks.filter(b => b.type === 'tool_result').map(b => b.tool_use_id);
      const lost = waiting.filter(id => !got.includes(id));
      if (lost.length) return `messages.${i - 1}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after: ${lost.join(', ')}.`;
      const odd = got.find(id => !waiting.includes(id));
      if (odd) return `messages.${i}.content.0: unexpected \`tool_use_id\` found in \`tool_result\` blocks: ${odd}.`;
      waiting = [];
    }
    for (const [j, b] of blocks.entries()) {
      const at = `messages.${i}.content.${j}`;
      if (b.type === 'text' && !String(b.text).trim()) return `${at}.text: text content blocks must be non-empty`;
      if (b.type === 'tool_use') {
        if (!/^[a-zA-Z0-9_-]+$/.test(b.id)) return `${at}.tool_use.id: String should match pattern '^[a-zA-Z0-9_-]+$'`;
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(b.name || '')) return `${at}.tool_use.name: String should match pattern '^[a-zA-Z0-9_-]{1,128}$'`;
        if (!isObj(b.input)) return `${at}.tool_use.input: Input should be a valid dictionary`;
        if (used.has(b.id)) return `${at}: \`tool_use\` ids must be unique`;
        used.add(b.id); waiting.push(b.id);
      }
      if (b.type === 'thinking' && flavor !== 'kimi' && b.signature !== 'sig-' + flavor) return `${at}: Invalid \`signature\` in \`thinking\` block`;
      if (flavor === 'kimi' && thinkingOn && b.type === 'tool_use' && !blocks.some(x => x.type === 'thinking')) return `thinking is enabled but reasoning_content is missing in assistant tool call message at index ${i}`;
    }
    // 正在进行的工具循环:开着经典思考时,最后一条 assistant 要以思考块开头。
    if (m.role === 'assistant' && i === lastAssistant && body.thinking?.type === 'enabled' && flavor !== 'kimi' && blocks.some(b => b.type === 'tool_use') && !['thinking', 'redacted_thinking'].includes(blocks[0].type)) return `messages.${i}.content.0.type: Expected \`thinking\` or \`redacted_thinking\`, but found \`${blocks[0].type}\`. When \`thinking\` is enabled, a final \`assistant\` message must start with a thinking block`;
  }
  return waiting.length ? 'messages: tool_use without tool_result' : '';
}

const PROBLEM = { chat: chatProblem, responses: responsesProblem, messages: messagesProblem };
const refusal = (protocol, flavor, message) => (['google', 'vague'].includes(flavor) ? [{ error: { code: 400, message, status: 'INVALID_ARGUMENT' } }]
  : protocol === 'messages' ? { type: 'error', error: { type: 'invalid_request_error', message } } : { error: { message, type: 'invalid_request_error', param: null, code: null } });
let serial = 0;
// 各家的编号习惯:有的比另一家的上限还长,有的带另一家不认的字符。
const callId = flavor => { serial += 1; const n = String(serial).padStart(4, '0'); return { openai: 'call_' + n + 'a'.repeat(20), google: 'function-call-' + n + '7'.repeat(16), mistral: ('m' + n + 'abcdefgh').slice(0, 9), kimi: 'file_read:' + serial, long: 'call_' + n + '__' + 'Zz9'.repeat(30), claude: 'toolu_01' + n + 'B'.repeat(16), groq: 'call_' + serial % 3 }[flavor] || 'call_' + n; };

// script(body, info) → { text, calls:[{name, args}], think, delayMs } ;同一份剧本三种协议共用。
async function startStrictProviders(script) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = ''; req.setEncoding('utf8'); req.on('data', d => { raw += d; });
    req.on('end', async () => {
      const [, flavor, , kind] = req.url.split('/');
      const protocol = kind === 'chat' ? 'chat' : kind;
      const body = json(raw) || {};
      if (!PROBLEM[protocol] || req.method !== 'POST') { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":{"message":"not found"}}'); return; }
      const problem = PROBLEM[protocol](body, flavor);
      const entry = { flavor, protocol, body, problem, stream: body.stream === true, at: Date.now() };
      seen.push(entry);
      if (problem) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify(refusal(protocol, flavor, problem))); return; }
      const said = await script(body, entry) || { text: 'ok' };
      if (said.delayMs) await new Promise(r => setTimeout(r, said.delayMs));
      if (res.destroyed) return;
      const calls = (said.calls || []).map(call => ({ ...call, id: callId(flavor), args: JSON.stringify(call.args || {}) }));
      if (body.stream !== true) {
        const reply = protocol === 'chat' ? { id: 'c', choices: [{ message: { role: 'assistant', content: said.text || 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 2 } }
          : protocol === 'responses' ? { id: 'r', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: said.text || 'ok' }] }], usage: { input_tokens: 9, output_tokens: 2 } }
            : { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: said.text || 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 2 } };
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(reply)); return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (value, event) => res.write((event ? `event: ${event}\n` : '') + `data: ${JSON.stringify(value)}\n\n`);
      if (protocol === 'chat') {
        const delta = (value, finish) => send({ id: 'c', choices: [{ index: 0, delta: value, ...(finish ? { finish_reason: finish } : {}) }] });
        if (said.think && ['kimi', 'long', 'groq'].includes(flavor)) delta({ reasoning_content: said.think });   // groq 会回这个字段、却不收它
        if (said.text) delta({ content: said.text });
        calls.forEach((call, index) => delta({ tool_calls: [{ index, id: call.id, type: 'function', function: { name: call.name, arguments: call.args }, ...(flavor === 'google' && index === 0 ? { extra_content: { google: { thought_signature: 'SIG+' + call.id } } } : {}) }] }));
        delta({}, calls.length ? 'tool_calls' : 'stop');
        send({ id: 'c', choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } }); res.write('data: [DONE]\n\n');
      } else if (protocol === 'responses') {
        send({ type: 'response.created', response: { id: 'r' } });
        if (said.think) send({ type: 'response.reasoning_text.delta', delta: said.think });
        if (said.text) send({ type: 'response.output_text.delta', delta: said.text });
        calls.forEach((call, i) => { const item = { type: 'function_call', id: 'fc_' + i, call_id: call.id, name: call.name, arguments: call.args }; send({ type: 'response.output_item.added', output_index: i, item: { ...item, arguments: '' } }); send({ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: i, delta: call.args }); send({ type: 'response.output_item.done', output_index: i, item }); });
        send({ type: 'response.completed', response: { id: 'r', status: 'completed', usage: { input_tokens: 9, output_tokens: 2 } } });
      } else {
        const ev = value => send(value, value.type); let index = 0;
        const block = (start, deltas) => { ev({ type: 'content_block_start', index, content_block: start }); deltas.forEach(delta => ev({ type: 'content_block_delta', index, delta })); ev({ type: 'content_block_stop', index }); index += 1; };
        ev({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], usage: { input_tokens: 9, output_tokens: 0 } } });
        if (said.think && body.thinking && body.thinking.type !== 'disabled') block({ type: 'thinking', thinking: '', signature: '' }, [{ type: 'thinking_delta', thinking: said.think }, { type: 'signature_delta', signature: flavor === 'kimi' ? '' : 'sig-' + flavor }]);
        if (said.text) block({ type: 'text', text: '' }, [{ type: 'text_delta', text: said.text }]);
        calls.forEach(call => block({ type: 'tool_use', id: call.id, name: call.name, input: {} }, [{ type: 'input_json_delta', partial_json: call.args }]));
        ev({ type: 'message_delta', delta: { stop_reason: calls.length ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 2 } }); ev({ type: 'message_stop' });
      }
      res.end();
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise(r => { server.close(r); server.closeAllConnections?.(); }) };
}
module.exports = { startStrictProviders, chatProblem, responsesProblem, messagesProblem, textOf };
