'use strict';
// 58 号方案批 1:服务商线协议登记表(04i PROVIDER_WIRE_PROTOCOLS)与前端协议表(public/js/provider-api-styles.js)。
// 加一种协议应当只要「服务端登记表一项 + 前端一行 + 两份语言包的文案键」,不用满仓找 `apiStyle === 'responses'`。本件钉:
//   [R] 登记表:冻结、键序、每项成员齐全且类型对、id 等于键;前端表键集合 / 键序 / serverWebSearch 与服务端逐一相同,
//       labelKey 在中英两份语言包里都有。
//   [N] 归一:normalizeProviderApiStyle(服务端与前端两份)对一张输入表(三个真协议、缺失、空串、大小写错、未登记的名字、
//       原型链名字、非字符串)的输出与修前 `x === 'responses' ? 'responses' : 'chat'` 逐项相同 —— 批 2 起唯一的差别是
//       'anthropic' 本身被认成 anthropic;providerWireProtocol 认服务商对象与协议值。
//   [M] 各成员金样:端点 / 模型清单 URL、请求头、基础请求体(chat 流式带 stream_options、非流式不带;Responses 的 instructions
//       缺省取首条 system、显式优先、foldSystem 折后插规则、serverItems 接在历史之后)、推理强度字段、工具翻译与服务端搜索映射、
//       输出上限字段名、短补全请求体、非流式回体解码(取字口径、截断与失败判据、用量与响应 id)、落历史字段。
//   [H] 延迟绑定:makeId / redact / 配对自愈经 ProviderWireHooks 由 07 绑好(缺 id 的工具调用拿到 call_<16 hex>、失败详情里的密钥被脱敏)。
//   [G] 结构锁:协议分叉只住 04i 与前端协议表 —— app/src 其余模块与 public 前端里不再有 `=== 'responses'` 比较、
//       respStyle / isResponses 变量,也不再直调 Responses 翻译函数与 04h 的 URL / 请求头原语。
// 流式事件语法的完整语料由 unit/provider-wire-stream.test.js 钉;出站请求体的逐字节形状由 unit/provider-http.test.js 钉(改字、起草)。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-wire-protocols-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
after(() => fs.rmSync(root, { recursive: true, force: true }));
const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const srv = require(path.join(app, 'server.js'));
const { PROVIDER_WIRE_PROTOCOLS, normalizeProviderApiStyle, providerWireProtocol, providerRequestHeaders } = srv;
const loadFrontend = () => import(pathToFileURL(path.join(app, 'public', 'js', 'provider-api-styles.js')).href);

test('mixed Responses input keeps the original text boundary after a visual steer', () => {
  const wire = PROVIDER_WIRE_PROTOCOLS.responses;
  const prefix = [{type:'text',text:'turn'}, {type:'image_url',image_url:{url:'data:image/png;base64,YWJj'}}];
  const messages = [{role:'user',content:[...prefix,{type:'text',text:'local state'}]}];
  const args = {model:'gpt-6.3-astra',stream:true,cacheEndpoint:'https://api.openai.com/v1/responses',cacheUserPrefix:prefix,messages};
  const initial = wire.encodeMessages(args);
  messages.push({role:'assistant',content:'answer'},{role:'user',content:'steer'});
  const next = wire.encodeMessages({...args, cacheUserOffset:1});
  assert.deepEqual(initial.input,next.input.slice(0,1));
  const parts = next.input[0].content;
  assert.ok(parts[0].prompt_cache_breakpoint);
  assert.ok(!parts[1].prompt_cache_breakpoint && !parts[2].prompt_cache_breakpoint);
  assert.equal(next.input.at(-1).content[0].text,'steer');
  assert.ok(!JSON.stringify(messages).includes('prompt_cache_breakpoint'));
});

test('Chat recording batches keep positions and rebase when tool pairing or history changes', () => {
  const adapter = PROVIDER_WIRE_PROTOCOLS.chat.nativeMedia({},'chat');
  const rows = [{note:'original',video:'data:video/mp4;base64,YWJj'}], slots = [];
  const messages = [{role:'user',content:'start'}];
  const initial = adapter.append({messages},rows,slots);
  messages.push({role:'assistant',tool_calls:[{id:'t'}]}, {role:'tool',tool_call_id:'t',content:'reply'});
  rows.push({note:'later',audio:'data:audio/wav;base64,YWJj',format:'wav'});
  const second = adapter.append({messages},rows,slots);
  assert.deepEqual(second.messages.slice(0,2),initial.messages);
  assert.equal(second.messages.at(-1).content[1].type,'input_audio');
  messages.push({role:'tool',tool_call_id:'u',content:'repaired'});
  const repaired = adapter.append({messages},rows,slots);
  assert.equal(repaired.messages.at(-2).tool_call_id,'u');
  const compact = adapter.append({messages:[{role:'user',content:'new summary'}]},rows,slots);
  assert.equal(compact.messages.length,2);
  assert.deepEqual(compact.messages[1].content.filter(p=>p.type==='text').map(p=>p.text),['original','later']);
  assert.ok(!JSON.stringify(slots).includes('YWJj'));
  assert.equal(messages.length,4);
});

test('official routing and stable user boundaries follow the actual endpoint and model', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  const url = 'https://api.openai.com/v1/responses';
  const args = { model: 'gpt-6.3-astra', stream: true, cacheEndpoint: url, cacheScope: 'private-scope',
    cacheUserPrefix: 'stable request', messages: [{role:'user',content:'prior'}, {role:'assistant',content:'answer'},
      {role:'user',content:'stable request\n\nchanging state'}] };
  const before = JSON.stringify(args);
  const body = responses.encodeMessages(args);
  const parts = body.input.at(-1).content;
  assert.deepEqual(parts[0].prompt_cache_breakpoint, {mode:'explicit'});
  assert.ok(body.input[0].content[0].prompt_cache_breakpoint);
  assert.ok(!parts[1].prompt_cache_breakpoint && !body.prompt_cache_options && !body.prompt_cache_key);
  assert.equal(parts.map(p => p.text).join(''), args.messages.at(-1).content);
  assert.equal(JSON.stringify(args), before);
  for (const cacheEndpoint of [undefined,'http://api.openai.com/v1/responses','https://api.openai.com.example.org/v1/responses']) {
    assert.ok(!JSON.stringify(responses.encodeMessages({...args, cacheEndpoint})).includes('prompt_cache_'));
  }
  for (const wire of [chat,responses]) {
    const old = {...args, model:'gpt-4.1', cacheEndpoint: wire.completionUrl('https://api.openai.com/v1')};
    const key = wire.encodeMessages(old).prompt_cache_key;
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(wire.encodeMessages({...old, messages: [...old.messages,{role:'user',content:'another turn'}]}).prompt_cache_key, key);
    assert.notEqual(wire.encodeMessages({...old, cacheScope:'different'}).prompt_cache_key, key);
    assert.ok(!wire.encodeMessages({...old, stream:false}).prompt_cache_key);
  }
  assert.equal(responses.retryBeforeToolsOn400(body,'context length exceeded', {url}), null);
  const plain = responses.retryBeforeToolsOn400(body,'unsupported prompt_cache_breakpoint', {url});
  assert.ok(!JSON.stringify(plain).includes('prompt_cache_breakpoint'));
  assert.equal(plain.input.at(-1).content.map(p => p.text).join(''), args.messages.at(-1).content);
  assert.ok(!JSON.stringify(responses.encodeMessages(args)).includes('prompt_cache_breakpoint'));
  assert.ok(JSON.stringify(responses.encodeMessages({...args,model:'gpt-6.2-astra'})).includes('prompt_cache_breakpoint'));
});

const MEMBERS = {
  nativeMedia: 'function',
  id: 'string', displayLabel: 'string', serverWebSearch: 'boolean', outputTokensField: 'string',
  endpointBase: 'function', completionUrl: 'function', modelsUrl: 'function', requestHeaders: 'function',
  encodeMessages: 'function', applyEffort: 'function', applyTemperature: 'function', applyTools: 'function', encodeQuick: 'function', applyOutputLimit: 'function',
  decodeCompletion: 'function', createStreamDecoder: 'function', normalizeUsage: 'function', assistantHistoryFields: 'function',
  retryOn400: 'function', retryBeforeToolsOn400: 'function', clientRestriction: 'function', handoffOnSwitch: 'function', preferVolatileTail: 'function', thinkingBoundToPrefix: 'function', thinkingOff: 'function',
};
// 修前的三元式,外加批 2 登记的 anthropic(大小写错、带空格的照旧落回 chat)。
const legacyStyle = value => (value === 'responses' ? 'responses' : value === 'anthropic' ? 'anthropic' : 'chat');
const INPUTS = ['chat', 'responses', undefined, null, '', 'Responses', 'RESPONSES', ' responses', 'anthropic', 'Anthropic', 'anthropic ', 'messages', 'openai', 42, true, {}, [],
  'toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf'];

test('[R] 登记表成员齐全、冻结;前端表与服务端逐一相同', async () => {
  assert.ok(Object.isFrozen(PROVIDER_WIRE_PROTOCOLS));
  assert.deepEqual(Object.keys(PROVIDER_WIRE_PROTOCOLS), ['chat', 'responses', 'anthropic'], '登记顺序即设置页下拉顺序');
  for (const [id, entry] of Object.entries(PROVIDER_WIRE_PROTOCOLS)) {
    assert.ok(Object.isFrozen(entry), `${id} 冻结`);
    assert.equal(entry.id, id);
    assert.equal(entry.thinkingOff({ anthropicThinking: 'off' }), id === 'anthropic');
    assert.equal(entry.thinkingOff({ anthropicThinking: 'adaptive' }), false);
    assert.deepEqual(Object.keys(entry).sort(), Object.keys(MEMBERS).sort(), `${id} 成员齐全`);
    for (const [key, kind] of Object.entries(MEMBERS)) assert.equal(typeof entry[key], kind, `${id}.${key} 是 ${kind}`);
    assert.equal(entry.preferVolatileTail('claude-sonnet-5-5'), id === 'anthropic', `${id} Claude 缓存布局由协议登记表决定`);
    assert.equal(entry.preferVolatileTail('deepseek-flash'), false, `${id} 非 Claude 沿用布局开关`);
  }
  const fe = await loadFrontend();
  assert.ok(Object.isFrozen(fe.PROVIDER_API_STYLES));
  assert.deepEqual(Object.keys(fe.PROVIDER_API_STYLES), Object.keys(PROVIDER_WIRE_PROTOCOLS), '前端键集合与键序同服务端');
  assert.deepEqual([...fe.PROVIDER_API_STYLE_IDS], Object.keys(PROVIDER_WIRE_PROTOCOLS));
  assert.equal(fe.PROVIDER_API_STYLE_DEFAULT, normalizeProviderApiStyle(undefined));
  const locales = ['zh-CN', 'en-US'].map(l => JSON.parse(fs.readFileSync(path.join(app, 'public', 'locales', l + '.json'), 'utf8')));
  for (const [id, row] of Object.entries(fe.PROVIDER_API_STYLES)) {
    assert.ok(Object.isFrozen(row), `前端 ${id} 冻结`);
    assert.deepEqual(Object.keys(row).sort(), ['anthropicOptions', 'id', 'labelKey', 'serverWebSearch']);
    assert.equal(typeof row.anthropicOptions, 'boolean', `${id}.anthropicOptions 是布尔`);
    assert.equal(row.id, id);
    assert.equal(row.serverWebSearch, PROVIDER_WIRE_PROTOCOLS[id].serverWebSearch, `${id}.serverWebSearch 两边同值`);
    for (const loc of locales) {
      assert.equal(typeof loc[row.labelKey], 'string', `${row.labelKey} 两份语言包都有`);
      assert.equal(PROVIDER_WIRE_PROTOCOLS[id].displayLabel, loc[row.labelKey], `${id} 后端品牌标签与前端现有语言标签一致`);
    }
  }
});

test('[N] 协议值归一与修前三元式逐项相同(服务端与前端两份)', async () => {
  const fe = await loadFrontend();
  for (const v of INPUTS) {
    assert.equal(normalizeProviderApiStyle(v), legacyStyle(v), `服务端 ${JSON.stringify(v)}`);
    assert.equal(fe.normalizeProviderApiStyle(v), legacyStyle(v), `前端 ${JSON.stringify(v)}`);
    assert.equal(providerWireProtocol({ apiStyle: v }).id, legacyStyle(v), `服务商对象 ${JSON.stringify(v)}`);
    if (typeof v !== 'object' || v === null) assert.equal(providerWireProtocol(v).id, legacyStyle(v), `协议值 ${JSON.stringify(v)}`);
    assert.equal(fe.providerApiStyleMeta(v).id, legacyStyle(v));
  }
  assert.equal(providerWireProtocol(null).id, 'chat');
  assert.equal(providerWireProtocol(undefined).id, 'chat');
  // sanitizeProvider 经同一个归一落盘:缺省与未登记的值都变成 'chat'
  const normalized = srv.normalizeConfig({ providers: [{ id: 'a', apiStyle: 'responses' }, { id: 'b', apiStyle: 'Responses' }, { id: 'c' }] });
  const cfg = normalized.config || normalized;
  assert.deepEqual(cfg.providers.filter(p => ['a', 'b', 'c'].includes(p.id)).map(p => p.apiStyle), ['responses', 'chat', 'chat']);
});

test('[U] 服务商卡片的协议能力位与候选值和服务端清洗口径一致', async () => {
  const fe = await loadFrontend();
  // anthropicOptions 只有 anthropic 为真(卡片按它显隐 Anthropic 专属三项,不写 apiStyle === 'anthropic' 的散判断)
  assert.deepEqual(Object.entries(fe.PROVIDER_API_STYLES).filter(([, row]) => row.anthropicOptions).map(([id]) => id), ['anthropic']);
  const get = raw => {
    const normalized = srv.normalizeConfig({ providers: [{ id: 'u', apiStyle: 'anthropic', ...raw }] });
    return (normalized.config || normalized).providers.find(p => p.id === 'u');
  };
  // 下拉里的每一个候选值,服务端清洗后原样落盘(空串 = 缺省:推理强度为 '',Anthropic 三项不落字段)
  const { EFFORT_ORDER } = await import('../../ruyi-workbench/app/public/js/thread-effort.js');
  for (const v of ['', ...EFFORT_ORDER]) assert.equal(get({ reasoning: true, reasoningEffort: v }).reasoningEffort, v, `reasoningEffort ${JSON.stringify(v)}`);
  for (const v of fe.ANTHROPIC_AUTH_CHOICES) assert.equal(get({ anthropicAuth: v }).anthropicAuth || '', v, `anthropicAuth ${JSON.stringify(v)}`);
  for (const v of fe.ANTHROPIC_THINKING_CHOICES) assert.equal(get({ anthropicThinking: v }).anthropicThinking || '', v, `anthropicThinking ${JSON.stringify(v)}`);
  assert.equal(get({ anthropicFallbacks: 'off' }).anthropicFallbacks, 'off');
  assert.equal('anthropicFallbacks' in get({ anthropicFallbacks: '' }), false, '空 = 缺省(开),不落字段');
  // 服务端认的值前端候选里一个不缺:每个候选之外的值都会被清成缺省
  assert.equal(get({ reasoning: true, reasoningEffort: 'ultra' }).reasoningEffort, '');
  assert.equal('anthropicAuth' in get({ anthropicAuth: 'basic' }), false);
  // 语音端点与子代理模型:空串不会盖掉服务端缺省(audioBaseUrl 不落字段,subagentModel 落空串)
  assert.equal('audioBaseUrl' in get({ audioBaseUrl: '' }), false);
  assert.equal(get({ audioBaseUrl: ' https://asr.example.com/v1 ' }).audioBaseUrl, 'https://asr.example.com/v1');
  assert.equal(get({ subagentModel: ' m1 ' }).subagentModel, 'm1');
  assert.equal(get({}).subagentModel, '');
});

test('[M] 端点、模型清单、请求头', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  const bases = [['https://h.x', 'https://h.x/v1', 'https://h.x'], ['https://h.x/v1/', 'https://h.x/v1', 'https://h.x/v1'], ['https://h.x/compatible-mode/v1', 'https://h.x/compatible-mode/v1', 'https://h.x/compatible-mode/v1'], ['', '', '']];
  for (const [base, v1, raw] of bases) {
    assert.equal(chat.endpointBase(base), v1);
    assert.equal(responses.endpointBase(base), raw);
    assert.equal(chat.completionUrl(base), v1 ? v1 + '/chat/completions' : '');
    assert.equal(responses.completionUrl(base), raw ? raw + '/responses' : '');
    assert.equal(chat.modelsUrl(base), v1 ? v1 + '/models' : '');
    assert.equal(responses.modelsUrl(base), v1 ? v1 + '/models' : '', 'Responses 的模型清单照旧在 {v1}/models');
  }
  const provider = { apiKey: ' k ', extraHeaders: { 'X-A': '1' } };
  for (const entry of [chat, responses]) assert.deepEqual(Object.entries(entry.requestHeaders(provider)), Object.entries(providerRequestHeaders(provider)));
});

test('[M] message provenance stays in history, outside Chat wire messages', () => {
  const message = { role: 'user', content: 'Peer reference, not a user request.', meta: { origin: 'agent_message', sourceSessionId: 'source' } };
  const encoded = PROVIDER_WIRE_PROTOCOLS.chat.encodeMessages({ model: 'm', messages: [message], stream: false });
  assert.deepEqual(encoded.messages, [{ role: 'user', content: message.content }]);
  assert.equal(message.meta.origin, 'agent_message', 'encoding must preserve provenance for later compaction');
});

test('[M] 请求体编码、推理强度、工具、输出上限、短补全', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  const messages = [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'q' }, { role: 'system', content: ' EXTRA ' }, { role: 'system', content: 'SYS' }];
  assert.equal(JSON.stringify(chat.encodeMessages({ model: 'm', messages, stream: true })),
    JSON.stringify({ model: 'm', messages, stream: true, stream_options: { include_usage: true } }));
  assert.equal(JSON.stringify(chat.encodeMessages({ model: 'm', messages, stream: false, instructions: 'ignored', serverItems: [{ x: 1 }] })),
    JSON.stringify({ model: 'm', messages, stream: false }));
  const userItem = { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'q' }] };
  assert.equal(JSON.stringify(responses.encodeMessages({ model: 'm', messages, stream: true })),
    JSON.stringify({ model: 'm', instructions: 'SYS', input: [userItem], stream: true }), 'instructions 缺省取首条 system');
  assert.equal(JSON.stringify(responses.encodeMessages({ model: 'm', messages, stream: false, instructions: 'EXPLICIT', serverItems: [{ type: 'web_search_call', id: 'ws' }] })),
    JSON.stringify({ model: 'm', instructions: 'EXPLICIT', input: [userItem, { type: 'web_search_call', id: 'ws' }], stream: false }), '显式 instructions 优先;服务端工具项接在历史之后');
  assert.equal(responses.encodeMessages({ model: 'm', messages, stream: false, foldSystem: true }).instructions, 'SYS\n\nEXTRA', 'foldSystem 折后插规则(去空白、与首条相同的不重复)');

  const effortChat = chat.applyEffort({ model: 'm' }, 'high');
  const effortResp = responses.applyEffort({ model: 'm' }, 'high');
  assert.deepEqual(effortChat, { model: 'm', reasoning_effort: 'high' });
  assert.deepEqual(effortResp, { model: 'm', reasoning: { effort: 'high' } });
  assert.deepEqual(chat.applyEffort({ model: 'm' }, ''), { model: 'm' });
  assert.deepEqual(srv.applyProviderReasoningEffort({ model: 'm' }, { reasoningEffort: 'low' }, 'responses'), { model: 'm', reasoning: { effort: 'low' } });
  assert.deepEqual(srv.applyProviderReasoningEffort({ model: 'm' }, { reasoningEffort: 'low' }, 'Responses'), { model: 'm', reasoning_effort: 'low' }, '未登记的协议值按缺省 chat');

  const tools = [{ type: 'function', function: { name: 'web_search', description: 'd', parameters: { type: 'object' } } }, { type: 'function', function: { name: 'file_read' } }];
  assert.deepEqual(chat.applyTools({}, tools, { serverWebSearch: true }), { tools, tool_choice: 'auto' });
  assert.deepEqual(responses.applyTools({}, tools, { serverWebSearch: false }), { tools: [
    { type: 'function', name: 'web_search', description: 'd', parameters: { type: 'object' } },
    { type: 'function', name: 'file_read', description: '', parameters: { type: 'object', properties: {} }, strict: false }], tool_choice: 'auto' });
  assert.equal(responses.applyTools({}, [{ type: 'function', name: 'file_read' }]).tools[0].strict, false);
  assert.deepEqual(responses.applyTools({}, tools, { serverWebSearch: true }).tools[0], { type: 'web_search' }, '服务端搜索只在显式开启时映射');

  assert.equal(chat.outputTokensField, 'max_tokens');
  assert.equal(responses.outputTokensField, 'max_output_tokens');
  const quick = [{ role: 'system', content: 'S1' }, { role: 'system', content: 'S2' }, { role: 'user', content: 'U1' }, { role: 'user', content: 'U2' }];
  assert.equal(JSON.stringify(chat.encodeQuick({ model: 'f', messages: quick, plain: false })),
    JSON.stringify({ model: 'f', messages: quick, stream: false, temperature: 0, max_tokens: 400, thinking: { type: 'disabled' }, enable_thinking: false }));
  assert.equal(JSON.stringify(responses.encodeQuick({ model: 'f', messages: quick, plain: true })),
    JSON.stringify({ model: 'f', instructions: 'S1\n\nS2', input: 'U1\nU2', stream: false, max_output_tokens: 400 }));
});

// 31 版(A):OpenAI 推理模型(o 系、gpt-5.x 推理档)只认缺省 temperature / top_p。修前用户配了温度,主回合每一发都 400:
// retryBeforeToolsOn400 只认缓存提示字段、applyTemperature 不看端点。现在协议登记表认这种拒收、去掉两样重打一次,
// 并按「端点 + 模型」记在进程里,之后同一端点上的同一模型直接不发。
const SAMPLING_400 = JSON.stringify({ error: { message: "Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.", type: 'invalid_request_error', param: 'temperature', code: 'unsupported_value' } });
const TOP_P_400 = JSON.stringify({ error: { message: "Unsupported parameter: 'top_p' is not supported with this model.", type: 'invalid_request_error', param: 'top_p', code: 'unsupported_parameter' } });
test('[S] 推理模型拒收采样参数:去掉 temperature / top_p 重打一次,按端点 + 模型记住', () => {
  for (const wire of [PROVIDER_WIRE_PROTOCOLS.chat, PROVIDER_WIRE_PROTOCOLS.responses]) {
    const url = wire.completionUrl('https://sampling-' + wire.id + '.example/v1');
    const model = 'o3-sampling-' + wire.id;
    const body = wire.applyTemperature(wire.encodeMessages({ model, messages: [{ role: 'user', content: 'q' }], stream: true }), 0.7, { url });
    assert.equal(body.temperature, 0.7, `${wire.id} 还没学到之前照发用户配的温度`);
    const before = JSON.stringify(body);
    const plain = wire.retryBeforeToolsOn400({ ...body, top_p: 0.9 }, SAMPLING_400, { url });
    assert.ok(plain, `${wire.id} 认得出采样参数拒收`);
    assert.ok(!('temperature' in plain) && !('top_p' in plain), `${wire.id} 重打的请求体去掉 temperature 与 top_p`);
    assert.equal(JSON.stringify({ ...plain, temperature: 0.7 }), before, `${wire.id} 其余字段原样(含 stream_options / input)`);
    assert.equal(JSON.stringify(body), before, `${wire.id} 不改调用方手里的请求体`);
    assert.ok(!('temperature' in wire.applyTemperature({ model }, 0.7, { url })), `${wire.id} 同一端点 + 同一模型之后直接不发`);
    assert.equal(wire.applyTemperature({ model: 'gpt-4.1' }, 0.7, { url }).temperature, 0.7, `${wire.id} 同一端点上的别的模型照发`);
    assert.equal(wire.applyTemperature({ model }, 0.7, { url: url + '-other' }).temperature, 0.7, `${wire.id} 别的端点上的同名模型照发`);
    assert.equal(wire.applyTemperature({ model }, 0.7).temperature, 0.7, `${wire.id} 不带端点的老调用形态照发`);
    assert.ok(!('temperature' in wire.applyTemperature({ model }, undefined, { url })), `${wire.id} 没配温度就不写`);
    const topP = wire.retryBeforeToolsOn400({ model: 'o4-top-p', top_p: 0.5, messages: [] }, TOP_P_400, { url });
    assert.deepEqual(topP, { model: 'o4-top-p', messages: [] }, `${wire.id} 只带 top_p 的也认`);
  }
  const chat = PROVIDER_WIRE_PROTOCOLS.chat;
  // 认法从严:没点名采样参数、只是范围不对、这一发根本没带、上下文超窗 —— 都不重打
  const url = 'https://strict.example/v1/chat/completions';
  assert.equal(chat.retryBeforeToolsOn400({ model: 'm', temperature: 0.7 }, "Unsupported parameter: 'logprobs' is not supported with this model.", { url }), null);
  assert.equal(chat.retryBeforeToolsOn400({ model: 'm', temperature: 3 }, 'Invalid value for temperature: must be between 0 and 2', { url }), null);
  assert.equal(chat.retryBeforeToolsOn400({ model: 'm' }, SAMPLING_400, { url }), null);
  assert.equal(chat.retryBeforeToolsOn400({ model: 'm', temperature: 0.7 }, TOP_P_400, { url }), null, '报文点名的 top_p 这一发根本没带:不认');
  assert.equal(chat.retryBeforeToolsOn400({ model: 'm', temperature: 0.7 }, "This model's maximum context length is 128000 tokens.", { url }), null);
  assert.equal(chat.applyTemperature({ model: 'm' }, 0.7, { url }).temperature, 0.7, '没重打的就没记住');
  // 缓存提示字段的老路照旧(采样之外的拒收仍走 retryWithoutOpenAiHints)
  assert.deepEqual(chat.retryBeforeToolsOn400({ model: 'gpt-4.1', prompt_cache_key: 'k', temperature: 0.2 }, 'Unrecognized request argument supplied: prompt_cache_key', { url }),
    { model: 'gpt-4.1', temperature: 0.2 });
});

// 复核:采样参数得是报文的主语。某个工具的参数恰好叫 temperature(温控、图像、LLM 类 MCP 工具)时,端点对工具参数结构的 400
// 也会带出 temperature 与 unknown / not permitted —— 修前就此去掉用户的温度、记住这条路由(之后一直丢温度),还用掉回合唯一一次兼容重打。
test('[S2] 采样拒收认主语:工具参数结构里的 temperature 不算;中文拒收说法认得出', () => {
  const chat = PROVIDER_WIRE_PROTOCOLS.chat;
  const url = 'https://schema-mention.example/v1/chat/completions';
  const tools = [{ type: 'function', function: { name: 'set_thermostat', parameters: { type: 'object', properties: { temperature: { type: 'number', exclusiveMinimum: 0 } } } } }];
  const body = { model: 'gemini-s2', temperature: 0.7, messages: [], tools };
  const schemaErrors = [
    JSON.stringify({ error: { code: 400, message: 'Invalid JSON payload received. Unknown name "exclusiveMinimum" at \'tools[0].function_declarations[0].parameters.properties[temperature].value\': Cannot find field.', status: 'INVALID_ARGUMENT' } }),
    JSON.stringify({ error: { message: "Invalid schema for function 'set_thermostat': In context=('properties', 'temperature'), 'exclusiveMinimum' is not permitted.", type: 'invalid_request_error', param: 'tools[0].function.parameters', code: 'invalid_function_parameters' } }),
    'Unknown field: parameters.temperature.exclusiveMinimum',
  ];
  for (const err of schemaErrors) assert.equal(chat.retryBeforeToolsOn400(body, err, { url }), null, err);
  assert.equal(chat.applyTemperature({ model: 'gemini-s2' }, 0.7, { url }).temperature, 0.7, '没认成采样拒收,这条路由的温度照发');
  // 主语是 temperature 的照认(带引号、不带引号、反引号),中文说法同样认
  const positives = [
    "Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.",
    'temperature is not supported with this model',
    'Invalid request: `temperature` only 1 is allowed for this model',
    '当前模型不支持 temperature 参数',
    'temperature参数仅支持默认值',
    '该模型的 top_p 只能为 1',
  ];
  positives.forEach((err, i) => {
    const model = 'o-s2-' + i;
    const plain = chat.retryBeforeToolsOn400({ model, temperature: 0.7, top_p: 0.9, messages: [] }, err, { url });
    assert.deepEqual(plain, { model, messages: [] }, err);
  });
  // 范围错仍不算(中文同理)
  assert.equal(chat.retryBeforeToolsOn400({ model: 'o-s2-range', temperature: 3, messages: [] }, 'temperature 取值范围为 [0, 2]', { url }), null);
});

test('[S3] 句尾改字的短补全:学到拒收采样参数之后 chat 不带 temperature:0', () => {
  const chat = PROVIDER_WIRE_PROTOCOLS.chat;
  const provider = { baseUrl: 'https://quick-sampling.example' };
  const url = chat.completionUrl(provider.baseUrl);
  const quick = [{ role: 'user', content: 'U' }];
  assert.equal(chat.encodeQuick({ model: 'o3-s3', messages: quick, plain: true, provider }).temperature, 0, '还没学到:照旧 temperature:0');
  assert.ok(chat.retryBeforeToolsOn400({ model: 'o3-s3', messages: quick, temperature: 0 }, SAMPLING_400, { url }));
  assert.ok(!('temperature' in chat.encodeQuick({ model: 'o3-s3', messages: quick, plain: false, provider })), '学到之后不带');
  assert.equal(chat.encodeQuick({ model: 'gpt-4.1', messages: quick, plain: true, provider }).temperature, 0, '同端点别的模型照带');
  assert.equal(chat.encodeQuick({ model: 'o3-s3', messages: quick, plain: true }).temperature, 0, '不带 provider(无端点)照带');
});

test('[O] 调用策略的输出上限档位按协议自己的字段名写', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  assert.deepEqual(chat.applyOutputLimit({ model: 'm' }, 8192), { model: 'm', max_tokens: 8192 });
  assert.deepEqual(responses.applyOutputLimit({ model: 'm' }, 16384.4), { model: 'm', max_output_tokens: 16384 });
  for (const bad of [0, -1, NaN, undefined, 'x']) assert.deepEqual(chat.applyOutputLimit({ model: 'm' }, bad), { model: 'm' }, `坏值 ${String(bad)} 不写`);
});

test('[M] 非流式回体解码、用量、落历史字段', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  const c = chat.decodeCompletion({ id: 'cc', choices: [{ finish_reason: 'length', message: { content: [{ type: 'text', text: '甲' }, { type: 'image_url' }, { text: '乙' }], reasoning: 'r' } }], usage: { prompt_tokens: 3 } });
  assert.equal(c.text, '甲乙', 'parts 数组拼 text(修前起草会得到 [object Object])');
  assert.equal(c.reasoning, 'r');
  assert.equal(c.finishReason, 'length');
  assert.equal(c.incomplete, true);
  assert.equal(c.incompleteReason, 'length');
  assert.equal(c.failed, false);
  assert.deepEqual(c.usage, { prompt_tokens: 3 });
  assert.equal(c.responseId, 'cc');
  const empty = chat.decodeCompletion(null);
  assert.deepEqual({ text: empty.text, reasoning: empty.reasoning, toolCalls: empty.toolCalls, usage: empty.usage, responseId: empty.responseId, failed: empty.failed, incomplete: empty.incomplete, incompleteReason: empty.incompleteReason },
    { text: '', reasoning: '', toolCalls: [], usage: null, responseId: '', failed: false, incomplete: false, incompleteReason: 'output limit' });

  const r = responses.decodeCompletion({ response: { id: 'rr' }, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' },
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'A' }, { type: 'refusal', text: 'NOPE' }, { type: 'input_text', text: 'B' }] }] });
  assert.equal(r.text, 'AB', 'Responses 只取 output_text / input_text');
  assert.equal(r.finishReason, 'length');
  assert.equal(r.incomplete, true);
  assert.equal(r.incompleteReason, 'max_output_tokens');
  assert.equal(r.responseId, 'rr');
  const f = responses.decodeCompletion({ status: 'failed', error: { code: 'server_error' } });
  assert.equal(f.failed, true);
  assert.equal(f.failedDetail, 'server_error');
  assert.equal(f.finishReason, 'error');
  assert.equal(chat.decodeCompletion({ status: 'FAILED', error: 'boom' }).failedDetail, 'boom');

  for (const entry of [chat, responses]) {
    const u = { prompt_tokens: 1 };
    assert.equal(entry.normalizeUsage(u), u, `${entry.id} 用量原样`);
    assert.deepEqual(entry.assistantHistoryFields({ reasoning: '想' }), { reasoning_content: '想' });
    assert.deepEqual(entry.assistantHistoryFields({ reasoning: '' }), {});
  }
});

test('[M2] 2026-10 走查(w1-provider):200 回体里装着失败 → failed / failureText;content_filter 与 Responses 的 incomplete 原因', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  // chat:顶层 {error}(没有 choices)、choices[0].error、finish_reason:'error'
  const quota = chat.decodeCompletion({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota', type: 'insufficient_quota' } });
  assert.equal(quota.failed, true, '200 + 顶层 error 现在算失败(10 的摘要调用也据此报真因,不再是「空摘要」)');
  assert.equal(quota.failureText, 'HTTP 429: insufficient_quota: You exceeded your current quota');
  assert.equal(quota.failedDetail, 'You exceeded your current quota');
  assert.equal(quota.finishReason, 'error');
  const inChoice = chat.decodeCompletion({ choices: [{ finish_reason: 'error', error: { code: 'server_error', message: 'upstream died' }, message: { role: 'assistant', content: '' } }] });
  assert.match(inChoice.failureText, /^HTTP 500: server_error: upstream died/);
  const bareFinish = chat.decodeCompletion({ choices: [{ finish_reason: 'error', message: { role: 'assistant', content: '半截' } }] });
  assert.match(bareFinish.failureText, /^Provider error: error: finish_reason=error/, 'finish_reason:error 即使带半截正文也是失败(与流式同口径)');
  const okWithNullError = chat.decodeCompletion({ error: null, choices: [{ finish_reason: 'stop', message: { content: 'hi' } }] });
  assert.equal(okWithNullError.failed, false);
  assert.equal(okWithNullError.failureText, '');
  assert.equal(chat.decodeCompletion({ choices: [{ finish_reason: 'stop', message: { content: 'x' } }], error: { message: 'warn' } }).failed, false, '有正文的回体里夹一个 error 不算失败');
  assert.equal(chat.decodeCompletion({ choices: [{ finish_reason: 'content_filter', message: { content: '' } }] }).finishReason, 'content_filter', 'chat 的 content_filter 原样透传');
  // Responses:failed 带文本(含超窗语义 → HTTP 400 前缀,与流式 response.failed 同口径);incomplete 的原因
  assert.equal(responses.decodeCompletion({ status: 'failed', error: { code: 'server_error', message: 'boom' } }).failureText, 'HTTP 500: Responses failed: boom', '有错误码的带上状态,照常重试(165 号文 111 点)');
  const limited = { code: 'rate_limit_exceeded', message: 'Rate limit reached: 30000 tokens per min. Try again in 2s.' };
  assert.match(responses.decodeCompletion({ status: 'failed', error: limited }).failureText, /^HTTP 429: Responses failed: Rate limit/, '限流不是「上下文太长」');
  assert.equal(responses.decodeCompletion({ status: 'failed' }).failureText, 'Responses failed (no error detail)');
  assert.match(responses.decodeCompletion({ status: 'failed', error: { message: 'maximum context length exceeded' } }).failureText, /^HTTP 400: Responses failed: maximum context/);
  assert.equal(responses.decodeCompletion({ status: 'completed', output: [] }).failureText, '');
  assert.equal(responses.decodeCompletion({ status: 'incomplete', incomplete_details: { reason: 'content_filter' }, output: [] }).finishReason, 'content_filter');
  assert.equal(responses.decodeCompletion({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }).finishReason, 'length');
  assert.equal(responses.decodeCompletion({ status: 'incomplete', output: [] }).finishReason, 'length', '没有原因时仍按 length(老行为)');
});

test('[H] 延迟绑定的环内工具已由 07 填好', () => {
  const { chat, responses } = PROVIDER_WIRE_PROTOCOLS;
  const calls = chat.decodeCompletion({ choices: [{ message: { tool_calls: [{ function: { name: 'file_read' } }] } }] }).toolCalls;
  assert.match(calls[0].id, /^call_[0-9a-f]{16}$/, 'makeId');
  const dec = responses.createStreamDecoder({ onEvent: () => {}, markUsage: () => {} });
  const fake = ['sk', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-');
  assert.equal(dec.feed({ type: 'response.failed', response: { error: { message: 'bad ' + fake } } }), true);
  assert.equal(dec.finish().httpError, 'Responses failed: bad «redacted»', 'redact');
  const limited = { code: 'rate_limit_exceeded', message: 'Rate limit reached: 30000 tokens per min. Try again in 2s.' };
  for (const [before, wanted] of [['', /^HTTP 429: Responses failed: Rate limit/], ['half an answer', /^Responses failed: Rate limit/]]) {
    const stream = responses.createStreamDecoder({ onEvent() {}, markUsage() {} }); if (before) stream.feed({ type: 'response.output_text.delta', delta: before });
    stream.feed({ type: 'response.failed', response: { status: 'failed', error: limited } }); assert.match(stream.finish().httpError, wanted, before || 'nothing said yet');
  }
  // 配对自愈:结尾缺 function_call_output 的 function_call 补一条合成结果(调用方的历史数组不动)
  const history = [{ role: 'user', content: 'q' }, { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'file_read', arguments: '{}' } }] }];
  const items = srv.buildResponsesInputItems(history);
  assert.equal(history.length, 2);
  assert.ok(items.some(i => i.type === 'function_call_output' && i.call_id === 'c1'), 'repairProviderHistoryPairing');
});

test('[G] 协议分叉只住 04i 与前端协议表', () => {
  const srcDir = path.join(app, 'src');
  const hits = [];
  const scan = (file, text, rules) => {
    text.split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      for (const [label, re] of rules) if (re.test(code)) hits.push(`${file}:${i + 1} ${label}: ${line.trim().slice(0, 120)}`);
    });
  };
  const backendRules = [
    ['与协议字面量比较', /===?\s*'responses'|'responses'\s*===?/],
    ['协议布尔变量', /\b(?:respStyle|isResponses|subApiStyle)\b/],
    ['直调 Responses 翻译', /\b(?:buildResponsesInputItems|toResponsesTools|toResponsesContent)\s*\(/],
    ['直调 04h URL / 请求头原语', /\b(?:providerCompletionUrl|providerApiBase|providerResponsesBase|providerRequestHeaders)\s*\(/],
  ];
  for (const file of fs.readdirSync(srcDir).filter(f => f.endsWith('.js'))) {
    if (file === '04h-provider-http.js' || file === '04i-provider-wire.js') continue;
    scan(file, fs.readFileSync(path.join(srcDir, file), 'utf8'), backendRules);
  }
  const frontendRules = [['与协议字面量比较', /apiStyle\s*===?\s*'|===?\s*'responses'/]];
  const pub = path.join(app, 'public');
  for (const file of [...fs.readdirSync(path.join(pub, 'js')).filter(f => f.endsWith('.js')).map(f => path.join('js', f)), 'app.js']) {
    if (file === path.join('js', 'provider-api-styles.js')) continue;
    scan(file, fs.readFileSync(path.join(pub, file), 'utf8'), frontendRules);
  }
  assert.deepEqual(hits, []);
});
