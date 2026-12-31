'use strict';
// 架构还债批 2·A:OpenAI 兼容服务商 HTTP 原语搬进 04h-provider-http.js 之后,出站请求与修前逐字节相同。
// 期望值是搬家前(bc9f19c7)的 server.js 对同一组输入实测抓下来的,这里写死,不依赖 git。
//   [H1] 端点 base 归一化:chat 归到 /vN(已有 /vN 或 /compatible-mode/v1 原样),responses 原样(只去尾斜杠)。
//   [H2] 补全 URL:base 为空 → '';chat → /chat/completions;responses → /responses。
//   [H3] 请求头:content-type → Bearer(key 去空白;空 key 不带)→ 自定义头整份覆盖(含覆盖 authorization);键序即插入序。
//   [H4] providerFixCompletion(句尾改字):URL、头、请求体逐字节;400 去掉思考开关再打一次;SSE 回体兜底;错误文本。
//   [H5] providerRawCompletion(起草/JSON 修复/记忆审稿):URL、头、请求体(身份系统层除外)逐字节;不认 SSE;错误文本。
//   [H6] 调用方 signal(04h 把它与内部超时合流):预取消不发请求、飞行中取消报 'request cancelled' 而不是超时文本、
//        不带 signal 时口径不变、结算后摘掉调用方 signal 上的监听器。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-provider-http-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { providerBaseWithV1, providerResponsesBase, providerApiBase, providerCompletionUrl, providerRequestHeaders, providerFixCompletion, providerRawCompletion } = srv;

const P = {
  A: { id: 'a', type: 'openai-compat', baseUrl: 'https://api.x.com', apiKey: ' sk-1 ', model: 'm1' },
  B: { id: 'b', type: 'openai-compat', baseUrl: 'https://api.x.com/v1/', apiKey: 'kb', model: 'm2', extraHeaders: { 'X-Custom': '1', authorization: 'Bearer override' } },
  C: { id: 'c', type: 'openai-compat', apiStyle: 'responses', baseUrl: 'https://api.deepseek.com/', apiKey: 'kc', model: 'ds' },
  D: { id: 'd', type: 'openai-compat', apiStyle: 'responses', baseUrl: 'https://h.example/v2', apiKey: '', keyOptional: true, model: 'md', extraHeaders: { 'X-Api-Key': 'zz' } },
  E: { id: 'e', type: 'openai-compat', baseUrl: 'http://127.0.0.1:11434', models: [{ id: 'llama' }], temperature: 0.3 },
  F: { id: 'f', type: 'openai-compat', baseUrl: '', apiKey: 'k', model: 'x' },
  G: { id: 'g', type: 'openai-compat', baseUrl: 'https://u:p@h.com/compatible-mode/v1', apiKey: 'k', model: 'x', reasoning: 'high' },
};
const H_JSON = ['content-type', 'application/json'];
const HEADERS = {
  A: [H_JSON, ['authorization', 'Bearer sk-1']],
  B: [H_JSON, ['authorization', 'Bearer override'], ['X-Custom', '1']],
  C: [H_JSON, ['authorization', 'Bearer kc']],
  D: [H_JSON, ['X-Api-Key', 'zz']],
  E: [H_JSON],
  G: [H_JSON, ['authorization', 'Bearer k']],
};
const URLS = {
  A: 'https://api.x.com/v1/chat/completions',
  B: 'https://api.x.com/v1/chat/completions',
  C: 'https://api.deepseek.com/responses',
  D: 'https://h.example/v2/responses',
  E: 'http://127.0.0.1:11434/v1/chat/completions',
  G: 'https://u:p@h.com/compatible-mode/v1/chat/completions',
};

// fetch 桩:按剧本逐发回应,记下每一发的 URL/方法/头(保序)/请求体。
const calls = [];
let script = [];
let lastSignal = null;
let lastRedirect;
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  lastSignal = (init && init.signal) || null;
  lastRedirect = init?.redirect;
  calls.push({ url, method: init && init.method, headers: Object.entries((init && init.headers) || {}), body: init && init.body, hasSignal: Boolean(init && init.signal) });
  const step = script.shift() || { status: 200, body: '{}' };
  if (step.throw) { const e = new Error(step.throw.message); if (step.throw.name) e.name = step.throw.name; throw e; }
  // abort:这一发的回体已拿到手,但调用方在此刻取消(验「取消后不再打兜底那一发」这类时序)。
  if (step.abort) step.abort();
  // hang:一直不回话,直到调用方把 signal 中止(模拟端点慢 + 用户按停)。
  if (step.hang) return await new Promise((_, reject) => {
    const s = init && init.signal;
    const onAbort = () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
    if (!s) { reject(new Error('stub hang needs a signal')); return; }
    if (s.aborted) onAbort(); else s.addEventListener('abort', onAbort, { once: true });
  });
  return new Response(step.body, { status: step.status, headers: { 'content-type': step.ct || 'application/json' } });
};
async function run(steps, fn) {
  calls.length = 0; script = steps.slice();
  const result = await fn();
  return { result, calls: calls.slice() };
}
const CHAT_OK = JSON.stringify({ choices: [{ message: { content: ' hello ' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
const RESP_OK = JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'hi' }] }], usage: { input_tokens: 1 } });
const SSE = 'data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"choices":[{"delta":{"content":"b"}}],"usage":{"prompt_tokens":1}}\n\ndata: [DONE]\n';
// 假密钥运行时拼出来:源码行不带 sk-<20+ 位> 字样,repo-hygiene (b) 的全仓密钥扫描不会把测试夹具当成真密钥。
const ERR_BODY = 'bad key ' + ['sk', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-') + ' happened';
const FIX_MSGS = [{ role: 'system', content: 'S1' }, { role: 'system', content: 'S2' }, { role: 'user', content: 'U1' }];
const FIX_CHAT_BODY = '{"model":"fm","messages":[{"role":"system","content":"S1"},{"role":"system","content":"S2"},{"role":"user","content":"U1"}],"stream":false,"temperature":0,"max_tokens":400,"thinking":{"type":"disabled"},"enable_thinking":false}';
const FIX_CHAT_PLAIN = '{"model":"fm","messages":[{"role":"system","content":"S1"},{"role":"system","content":"S2"},{"role":"user","content":"U1"}],"stream":false,"temperature":0,"max_tokens":400}';
const FIX_RESP_BODY = '{"model":"fm","instructions":"S1\\n\\nS2","input":"U1","stream":false,"max_output_tokens":400,"reasoning":{"effort":"minimal"}}';
const FIX_RESP_PLAIN = '{"model":"fm","instructions":"S1\\n\\nS2","input":"U1","stream":false,"max_output_tokens":400}';

test('keyless model POSTs block redirects for ordinary pictures only', async () => {
  const picture = 'data:image/png;base64,YQ==';
  const rows = part => [{ role: 'user', content: [part] }];
  for (const [body, expected] of [
    [{ messages: rows({ type: 'image_url', image_url: { url: picture } }) }, 'error'],
    [{ input: rows({ type: 'input_image', image_url: picture }) }, 'error'],
    [{ messages: rows({ type: 'tool_result', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'YQ==' } }] }) }, 'error'],
    [{ messages: rows({ type: 'text', text: 'image_url' }) }, undefined],
  ]) {
    await run([], () => srv.providerConnectionTestHooks.providerModelPostOnce({ url: URLS.E, headers: providerRequestHeaders(P.E), body }));
    assert.equal(calls.length, 1);
    assert.equal(lastRedirect, expected);
  }
});

test('[H1] 端点 base 归一化(chat 归 /vN,responses 原样)', () => {
  const table = [
    ['', '', ''], ['  ', '', ''], [null, '', ''], [undefined, '', ''],
    ['https://a.b', 'https://a.b/v1', 'https://a.b'],
    ['https://a.b/', 'https://a.b/v1', 'https://a.b'],
    ['https://a.b/v1', 'https://a.b/v1', 'https://a.b/v1'],
    ['https://a.b/V3//', 'https://a.b/V3', 'https://a.b/V3'],
    ['https://a.b/compatible-mode/v1', 'https://a.b/compatible-mode/v1', 'https://a.b/compatible-mode/v1'],
    ['https://a.b/api', 'https://a.b/api/v1', 'https://a.b/api'],
    // OpenAI 的 Responses 只在 /v1 下:根地址拼出来的 /responses 是 404
    ['https://api.openai.com/', 'https://api.openai.com/v1', 'https://api.openai.com/v1'],
    ['https://api.openai.com/v1', 'https://api.openai.com/v1', 'https://api.openai.com/v1'],
    ['https://api.openai.com.a.b', 'https://api.openai.com.a.b/v1', 'https://api.openai.com.a.b'],
  ];
  for (const [input, v1, resp] of table) {
    assert.equal(providerBaseWithV1(input), v1, 'v1 ' + input);
    assert.equal(providerResponsesBase(input), resp, 'responses ' + input);
    assert.equal(providerApiBase(input, false), v1);
    assert.equal(providerApiBase(input, true), resp);
  }
});

test('[H2] 补全 URL', () => {
  for (const [k, url] of Object.entries(URLS)) assert.equal(providerCompletionUrl(P[k].baseUrl, P[k].apiStyle === 'responses'), url, k);
  assert.equal(providerCompletionUrl('', false), '');
  assert.equal(providerCompletionUrl('   ', true), '');
});

test('[H3] 请求头(键序、Bearer 去空白、空 key 不带、自定义头覆盖)', () => {
  for (const [k, entries] of Object.entries(HEADERS)) assert.deepEqual(Object.entries(providerRequestHeaders(P[k])), entries, k);
  assert.deepEqual(Object.entries(providerRequestHeaders({ apiKey: '   ' })), [H_JSON]);
  assert.deepEqual(providerRequestHeaders(null), { 'content-type': 'application/json' });
  const shared = { 'X-A': '1' };
  const h = providerRequestHeaders({ apiKey: 'k', extraHeaders: shared });
  h['X-B'] = '2';
  assert.deepEqual(shared, { 'X-A': '1' }, '返回的是新对象,不改配置里的自定义头');
});

test('[H4] providerFixCompletion 各端点形状的出站请求逐字节', async () => {
  for (const k of ['A', 'B', 'C', 'D', 'E', 'G']) {
    const responses = P[k].apiStyle === 'responses';
    const r = await run([{ status: 200, body: responses ? RESP_OK : CHAT_OK }], () => providerFixCompletion(P[k], 'fm', FIX_MSGS));
    assert.deepEqual(r.result, responses
      ? { ok: true, content: 'hi', usage: { input_tokens: 1 }, model: 'fm' }
      : { ok: true, content: 'hello', usage: { prompt_tokens: 3, completion_tokens: 2 }, model: 'fm' }, k);
    assert.deepEqual(r.calls, [{ url: URLS[k], method: 'POST', headers: HEADERS[k], body: responses ? FIX_RESP_BODY : FIX_CHAT_BODY, hasSignal: true }], k);
  }
});

test('[H4] providerFixCompletion:400 去掉思考开关再打一次;SSE 兜底;错误文本', async () => {
  let r = await run([{ status: 400, body: '{"error":"unknown field thinking"}' }, { status: 200, body: RESP_OK }], () => providerFixCompletion(P.C, 'fm', FIX_MSGS));
  assert.deepEqual(r.calls.map(c => c.body), [FIX_RESP_BODY, FIX_RESP_PLAIN]);
  assert.equal(r.result.ok, true);
  r = await run([{ status: 400, body: '{"error":"x"}' }, { status: 400, body: '{"error":"y"}' }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.calls.map(c => c.body), [FIX_CHAT_BODY, FIX_CHAT_PLAIN]);
  assert.deepEqual(r.result, { ok: false, error: 'HTTP 400: {"error":"y"}' });
  r = await run([{ status: 500, body: ERR_BODY }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'HTTP 500' });   // 回体不是 JSON → 不回显
  r = await run([{ status: 200, body: SSE, ct: 'text/event-stream' }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: true, content: 'ab', usage: { prompt_tokens: 1 }, model: 'fm' });
  r = await run([{ status: 200, body: SSE, ct: 'text/event-stream' }], () => providerFixCompletion(P.C, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'empty completion', usage: { prompt_tokens: 1 } });
  r = await run([{ status: 200, body: '{"choices":[{"message":{"content":"  "}}],"usage":{"x":1}}' }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'empty completion', usage: { x: 1 } });
  r = await run([{ throw: { name: 'AbortError', message: 'aborted' } }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'timeout (20s)' });
  r = await run([{ throw: { message: 'boom' } }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'boom' });
  r = await run([{ throw: { message: '' } }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'request failed' });
  r = await run([], () => providerFixCompletion(P.A, '', FIX_MSGS));
  assert.deepEqual(r, { result: { ok: false, error: 'no model' }, calls: [] });
  r = await run([], () => providerFixCompletion(P.F, 'fm', FIX_MSGS));
  assert.deepEqual(r, { result: { ok: false, error: 'provider base URL is not set' }, calls: [] });
});

// 31 版复核:句尾改字落在 OpenAI 推理模型(o 系、gpt-5.x)上 —— 先报不认 thinking 开关,去掉之后又报 temperature 只收缺省值。
// 修前只有 plain 那一发,两发都 400,每次改字都失败;现在第二发又被拒收 temperature 时问协议登记表去掉它再打一次(至多三发),
// 并按「端点 + 模型」记住:之后同一端点上的同一模型的短补全直接不带 temperature:0。别的 400 仍只有两发(上一件钉着)。
test('[H4b] providerFixCompletion:推理模型拒收 temperature:0', async () => {
  const THINK_400 = JSON.stringify({ error: { message: 'Unrecognized request argument supplied: thinking', type: 'invalid_request_error', param: null, code: null } });
  const TEMP0_400 = JSON.stringify({ error: { message: "Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported.", type: 'invalid_request_error', param: 'temperature', code: 'unsupported_value' } });
  const quick = (model, plain, temp) => JSON.stringify({ model, messages: FIX_MSGS, stream: false, ...(temp ? { temperature: 0 } : {}), max_tokens: 400, ...(plain ? {} : { thinking: { type: 'disabled' }, enable_thinking: false }) });
  let r = await run([{ status: 400, body: THINK_400 }, { status: 400, body: TEMP0_400 }, { status: 200, body: CHAT_OK }], () => providerFixCompletion(P.A, 'o3-h4b', FIX_MSGS));
  assert.equal(r.result.ok, true, JSON.stringify(r.result));
  assert.deepEqual(r.calls.map(c => c.body), [quick('o3-h4b', false, true), quick('o3-h4b', true, true), quick('o3-h4b', true, false)]);
  r = await run([{ status: 400, body: THINK_400 }, { status: 200, body: CHAT_OK }], () => providerFixCompletion(P.A, 'o3-h4b', FIX_MSGS));
  assert.equal(r.result.ok, true);
  assert.deepEqual(r.calls.map(c => c.body), [quick('o3-h4b', false, false), quick('o3-h4b', true, false)], '记住了:之后不带 temperature:0');
  // 先报 temperature 的端点:先只去掉 temperature(思考开关照带);那一发又被拒,再去掉思考开关(此时已学到,不带 temperature)
  r = await run([{ status: 400, body: TEMP0_400 }, { status: 400, body: THINK_400 }, { status: 200, body: CHAT_OK }], () => providerFixCompletion(P.A, 'o4-h4b', FIX_MSGS));
  assert.equal(r.result.ok, true);
  assert.deepEqual(r.calls.map(c => c.body), [quick('o4-h4b', false, true), quick('o4-h4b', false, false), quick('o4-h4b', true, false)]);
  assert.equal(JSON.parse((await run([{ status: 200, body: CHAT_OK }], () => providerFixCompletion(P.A, 'gpt-4.1-h4b', FIX_MSGS))).calls[0].body).temperature, 0, '同端点别的模型照带 temperature:0');
});

// 31 版复核:辅助调用 + 远端未知模型(gpt-5.x 等不在调用策略表里的)缺省不发推理字段,但用户自己压到 none / minimal / low 的照发 ——
// 只按「不发」走的话,刻意调低的用户反倒回到服务端缺省档(gpt-5 是 medium),线程起名 / 记忆审稿更慢更贵。高于 low 的不发。
test('[H5c] providerRawCompletion:远端未知模型上用户压低的推理档照发,高档不发', async () => {
  for (const [effort, sent] of [['none', 'none'], ['minimal', 'minimal'], ['low', 'low'], ['medium', undefined], ['xhigh', undefined], ['', undefined]]) {
    const r = await run([{ status: 200, body: CHAT_OK }], () => providerRawCompletion({ ...P.A, id: 'h5c-' + (effort || 'default'), reasoningEffort: effort }, RAW_HIST));
    const body = JSON.parse(r.calls[0].body);
    assert.equal(body.reasoning_effort, sent, `chat ${effort || '(default)'}`);
    assert.ok(!('max_tokens' in body), '未知模型不发输出上限');
  }
  // Where the table (04ic) knows the levels, the nearest one that exists is sent: gpt-5 has minimal, gpt-5.6 and DeepSeek do not.
  for (const [baseUrl, model, sent] of [['https://api.openai.com/v1', 'gpt-5', 'minimal'], ['https://api.openai.com/v1', 'gpt-5.6-h5c', 'low'], [P.C.baseUrl, 'unknown-h5c', 'low']]) {
    const r = await run([{ status: 200, body: RESP_OK }], () => providerRawCompletion({ ...P.C, baseUrl, id: 'h5c-resp-' + model, model, reasoningEffort: 'minimal' }, RAW_HIST));
    assert.deepEqual(JSON.parse(r.calls[0].body).reasoning, { effort: sent }, `responses ${model}`);
  }
});

// providerRawCompletion 的首条 system(chat)/instructions 开头(responses)是提示词包里的身份层 —— 那是提示词的事,
// 不归本件钉;换成占位后其余字节逐字比对。
function maskIdentity(body) {
  const j = JSON.parse(body);
  if (Array.isArray(j.messages)) j.messages[0].content = '<identity>';
  if (typeof j.instructions === 'string') j.instructions = '<identity>' + j.instructions.slice(j.instructions.indexOf('\n\nSYS EXTRA'));
  return JSON.stringify(j);
}
const RAW_HIST = [{ role: 'system', content: 'SYS EXTRA' }, { role: 'user', content: 'q' }];
const RAW_CHAT = model => `{"model":"${model}","messages":[{"role":"system","content":"<identity>"},{"role":"system","content":"SYS EXTRA"},{"role":"user","content":"q"}],"stream":false}`;
const RAW_RESP = model => `{"model":"${model}","instructions":"<identity>\\n\\nSYS EXTRA","input":[{"type":"message","role":"user","content":[{"type":"input_text","text":"q"}]}],"stream":false}`;

test('[H5] providerRawCompletion 各端点形状的出站请求逐字节(身份层除外)', async () => {
  const expected = {
    A: { body: RAW_CHAT('m1'), result: { ok: true, content: 'hello', usage: { prompt_tokens: 3, completion_tokens: 2 }, model: 'm1' } },
    B: { body: RAW_CHAT('m2'), result: { ok: true, content: 'hello', usage: { prompt_tokens: 3, completion_tokens: 2 }, model: 'm2' } },
    C: { body: RAW_RESP('ds'), result: { ok: true, content: 'hi', usage: { input_tokens: 1 }, model: 'ds' } },
    D: { body: RAW_RESP('md'), result: { ok: true, content: 'hi', usage: { input_tokens: 1 }, model: 'md' } },
    E: { body: RAW_CHAT('llama').replace('"stream":false}', '"stream":false,"temperature":0.3}'), result: { ok: true, content: 'hello', usage: { prompt_tokens: 3, completion_tokens: 2 }, model: 'llama' } },
    G: { body: RAW_CHAT('x'), result: { ok: true, content: 'hello', usage: { prompt_tokens: 3, completion_tokens: 2 }, model: 'x' } },
  };
  for (const [k, exp] of Object.entries(expected)) {
    const responses = P[k].apiStyle === 'responses';
    const r = await run([{ status: 200, body: responses ? RESP_OK : CHAT_OK }], () => providerRawCompletion(P[k], RAW_HIST));
    assert.deepEqual(r.result, exp.result, k);
    assert.equal(r.calls.length, 1, k);
    assert.equal(r.calls[0].url, URLS[k], k);
    assert.equal(r.calls[0].method, 'POST', k);
    assert.deepEqual(r.calls[0].headers, HEADERS[k], k);
    assert.equal(r.calls[0].hasSignal, true, k);
    assert.equal(maskIdentity(r.calls[0].body), exp.body, k);
  }
});

test('[H5] providerRawCompletion 错误文本(脱敏、超时、抛错、空补全、不认 SSE)', async () => {
  let r = await run([{ status: 500, body: ERR_BODY }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'HTTP 500: bad key «redacted» happened' });
  r = await run([{ status: 401, body: ERR_BODY }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'HTTP 401: bad key «redacted» happened', final: true });
  r = await run([{ status: 200, body: 'not json' }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'provider returned an empty completion' });
  r = await run([{ status: 200, body: SSE, ct: 'text/event-stream' }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'provider returned an empty completion' });
  r = await run([{ throw: { name: 'AbortError', message: 'aborted' } }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'draft request timed out (60s)' });
  r = await run([{ throw: { message: 'boom' } }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'boom' });
  r = await run([{ throw: { message: '' } }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'draft request failed' });
  r = await run([], () => providerRawCompletion(P.F, RAW_HIST));
  assert.deepEqual(r, { result: { ok: false, error: 'provider base URL is not set' }, calls: [] });
});

test('[H5b] 2026-10 走查(w1-provider):200 回体里装着失败 → 报真因,不再是「空补全」(chat 顶层 error、Responses failed、脱敏、截断)', async () => {
  let r = await run([{ status: 200, body: JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota', type: 'insufficient_quota' } }) }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'provider returned a failed completion: You exceeded your current quota', final: true });
  r = await run([{ status: 200, body: JSON.stringify({ error: 'bad key ' + ['sk', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-') }) }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.match(r.result.error, /^provider returned a failed completion: bad key /);
  assert.doesNotMatch(r.result.error, /abcdefghijklmnop/, '失败详情经脱敏');
  r = await run([{ status: 200, body: JSON.stringify({ status: 'failed', error: { code: 'server_error', message: 'boom' } }) }], () => providerRawCompletion(P.C, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'provider returned a failed completion: boom' });
  r = await run([{ status: 200, body: JSON.stringify({ status: 'failed' }) }], () => providerRawCompletion(P.C, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'provider returned a failed completion: Responses failed (no error detail)' }, '没有详情时说明「没有错误详情」');
  // 对照:有正文的回体里夹一个 error:null 仍然成功
  r = await run([{ status: 200, body: JSON.stringify({ error: null, choices: [{ message: { content: 'fine' } }] }) }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.equal(r.result.ok, true);
  assert.equal(r.result.content, 'fine');
});

test('[H6] 调用方 signal:取消不报成超时、预取消不发请求、结算后不留监听器', async () => {
  // ① 调用前就取消了:一发都不发(隐私闸/媒体钩子也不白走)
  const pre = new AbortController(); pre.abort();
  let r = await run([], () => providerRawCompletion(P.A, RAW_HIST, { signal: pre.signal }));
  assert.deepEqual(r, { result: { ok: false, error: 'request cancelled', cancelled: true }, calls: [] });
  r = await run([], () => providerFixCompletion(P.A, 'fm', FIX_MSGS, { signal: pre.signal }));
  assert.deepEqual(r, { result: { ok: false, error: 'request cancelled', cancelled: true }, calls: [] });

  // ② 飞行中取消:报取消,不报 'draft request timed out (60s)' / 'timeout (20s)'(那是端点慢的口径)
  calls.length = 0; script = [{ hang: true }];
  const mid = new AbortController();
  const pending = providerRawCompletion(P.A, RAW_HIST, { signal: mid.signal });
  await new Promise(res => setImmediate(res));
  mid.abort();
  r = await pending;
  assert.deepEqual(r, { ok: false, error: 'request cancelled', cancelled: true });
  assert.equal(calls.length, 1);
  assert.equal(Boolean(lastSignal && lastSignal.aborted), true, 'fetch 拿到的是合流后已中止的那个信号');

  calls.length = 0; script = [{ hang: true }, { hang: true }];
  const mid2 = new AbortController();
  const pending2 = providerFixCompletion(P.A, 'fm', FIX_MSGS, { signal: mid2.signal });
  await new Promise(res => setImmediate(res));
  mid2.abort();
  r = await pending2;
  assert.deepEqual(r, { ok: false, error: 'request cancelled', cancelled: true });
  assert.equal(calls.length, 1, '取消中只发过这一发');

  // ②b 已取消 → 报 cancelled,不报 'HTTP 400'。注:05 里没有单独的「取消就别再打兜底那一发」守卫 ——
  // 取消走的是 threw 分支(status 0),`status === 400` 根本为假;这里钉的是错误文本与「取消没有多打一发」。
  const retryCtrl = new AbortController();
  r = await run([{ status: 400, body: '{"error":"x"}', abort: () => retryCtrl.abort() }, { status: 200, body: CHAT_OK }],
    () => providerFixCompletion(P.A, 'fm', FIX_MSGS, { signal: retryCtrl.signal }));
  assert.deepEqual(r.result, { ok: false, error: 'request cancelled', cancelled: true });
  assert.equal(r.calls.length, 1, '400 之后已取消:没有再出网一发');

  // ③ 不带 signal 时口径不变:夹具抛 AbortError = 内部计时器那一发 → 仍是超时文本
  r = await run([{ throw: { name: 'AbortError', message: 'aborted' } }], () => providerRawCompletion(P.A, RAW_HIST));
  assert.deepEqual(r.result, { ok: false, error: 'draft request timed out (60s)' });
  r = await run([{ throw: { name: 'AbortError', message: 'aborted' } }], () => providerFixCompletion(P.A, 'fm', FIX_MSGS));
  assert.deepEqual(r.result, { ok: false, error: 'timeout (20s)' });

  // ④ 正常结算后调用方才取消:结果不受影响,且调用方 signal 上的监听器已经摘掉(回合级 signal 活得很久)
  const added = []; let addCalls = 0;
  const fake = {
    aborted: false,
    addEventListener: (_t, fn) => { addCalls++; added.push(fn); },
    removeEventListener: (_t, fn) => { const i = added.indexOf(fn); if (i >= 0) added.splice(i, 1); },
  };
  const done = await run([{ status: 200, body: CHAT_OK }], () => providerRawCompletion(P.A, RAW_HIST, { signal: fake }));
  assert.equal(done.result.ok, true);
  assert.equal(addCalls, 1, '取消语义靠这个监听器:确实挂过');
  assert.equal(added.length, 0, '结算后摘掉,不留在调用方 signal 上');
});

process.on('exit', () => {
  global.fetch = realFetch;
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ }
});
