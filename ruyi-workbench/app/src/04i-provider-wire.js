// 04i-provider-wire.js - 58 号方案:服务商线协议登记表(批 1 chat / responses;批 2 anthropic,编解码住 04i-provider-anthropic.js)。
//
// 「模型服务商」引擎(内部引擎 id openai,runOpenAiTurn)会说几种线协议:OpenAI Chat Completions(apiStyle:'chat',缺省)
// 与 OpenAI Responses(apiStyle:'responses')。修前协议知识散在 05/06/07/08/09/10 约 47 处 `apiStyle === 'responses' ? … : …`,
// 加一种协议就要满仓找。现在协议之间的全部差异住在这张表里,调用点只问 providerWireProtocol(provider).xxx。
// 内部历史始终是 OpenAI chat 形(role/content/tool_calls/tool_call_id/reasoning_content),差异只在出站编码与入站解码两个边上。
//
// 加一种协议 = 在 PROVIDER_WIRE_PROTOCOLS 登记一项(成员齐全,unit/provider-wire-protocols.test.js 钉)+ 前端
// public/js/provider-api-styles.js 加一行(键集合与这里逐一相同,同一件单测钉)。
//
// 依赖纪律:造 ID 与读取缓存命中数(00)、脱敏(04-permission-runtime)、配对与参数自愈(02)
// 都在同一依赖环里,直接引用会把本模块拽进环。这些工具走
// ProviderWireHooks 延迟绑定,由 07-autonomy 在顶层一次填好(先例 06j SchedulerHooks、01f cliHost);单文件加载即执行,
// 早于任何一次调用。局部量一律【不叫 text】(outText / said / out):扫描器按顶层符号名认引用,00-boot 有个 text() 响应助手,
// 裸标识符 text 会凭空造出一条 04i -> 00-boot 的边、把本模块拖进 SCC(与 06i 同一个坑);对象键 text: 不算引用。
//
// 表项成员(每项冻结;函数成员一律是函数,不用 null 表示「没有这一步」):
//   id                         协议值(= provider.apiStyle,经 normalizeProviderApiStyle 归一)
//   serverWebSearch            能否把本地 web_search 映射成服务端工具(provider.serverWebSearch 只对它为 true 的协议生效)
//   endpointBase(service)      显示 / failover 粘住键用的 base(不带网址参数)
//   completionUrl(service)     补全端点;没有地址 → ''(调用方据此报「provider base URL is not set」)
//   modelsUrl(service)         模型清单端点;没有地址 → ''。三个都收整个服务商对象:照写的地址与参数住在 01w,只给地址文字会丢掉它们
//   requestHeaders(provider, { model })            出站请求头(anthropic 按模型带 beta 头;另两种协议不看 model)
//   encodeMessages({ model, messages, stream, instructions, serverItems, foldSystem })
//                              基础请求体。messages 是 chat 形历史,首条是 system;instructions 缺省取首条 system 的正文,
//                              foldSystem 再把历史里后插的 system/developer 规则折进去(Responses 没有多 system 通道);
//                              serverItems 是上一发回来的服务端工具项(Responses 的 web_search_call),原样接在历史之后
//   applyEffort(body, effort)  推理强度字段(effort 为空不写)
//   applyTemperature(body, t, { url })  采样温度(t 为 undefined 不写;anthropic 对拒收采样参数的新 Claude 模型不写;
//                              chat / responses 在这个端点 + 模型从 400 学到「不收采样参数」之后不写,见 retryWithoutSampling)
//   applyTools(body, tools, { serverWebSearch, final })   收尾用 none,工具表和前面相同
//   outputTokensField          输出上限字段名
//   applyOutputLimit(body, tokens, { provider })   调用策略给的输出上限档位(10 摘要 / 06 辅助调用):写进 outputTokensField;
//                              anthropic 再按「端点 + 模型」学到的网关上限封顶,经典思考的预算放不下就跟着收
//   encodeQuick({ model, messages, plain, provider })  句尾改字那种短补全:400 token、尽量关思考;plain = 去掉思考开关重打的那一发
//                              (provider 可选:anthropic 据它的端点取「学到的 max_tokens 上限」;chat 据它的端点认「学到的拒收采样参数」,
//                              学到之后不带 temperature:0;responses 不看)
//   decodeCompletion(payload, { requestModel })    非流式回体 → { text, reasoning, toolCalls, finishReason, incomplete, incompleteReason,
//                              failed, failedDetail, failureText, usage, responseId[, providerBlocks] }(text 未 trim)
//                              failureText:回体本身装着失败(chat 200 + 顶层 error、Responses status:'failed'、Anthropic type:'error' / refusal)时
//                              与流式解码器同形的 httpError 文本(还没吐内容且认得出状态码 → 'HTTP <status>: …'),否则 '' —— 07 非流式分支据此报 httpError
//   createStreamDecoder({ onEvent, markUsage, requestModel })    流式事件解码器:feed(evt) → 这一帧是否终止流;
//                              finish() → { text, reasoning, finishReason, toolCalls, [httpError,] providerResponseId[, providerBlocks] }
//                              markUsage(usage, cut):cut = 中途断了,输出那一项只是开头报的数,记账的一方按已流出的文字估
//                              over() → 已经给了结束原因(之后不会再有回答的内容);有明确终止事件的协议不必给
//   normalizeUsage(usage)      用量归一到 OpenAI 口径(prompt_tokens 含缓存);chat / responses 原样
//   assistantHistoryFields(call)                   本次回复随 assistant 消息落进历史的协议字段
//   retryOn400(body, errText, { url, dropped })  400 的协议内兼容重打:返回去掉冲突字段的新请求体,或 null(不重打)。chat / responses 只去
//                              报文点名的可选字段(推理强度、tool_choice、stream_options);去掉了什么记进 dropped(可选数组):
//                              { field, value } = 顶层字段,{ replay: true } = 历史思考块。
//   retryBeforeToolsOn400(body, errText, { url }) 明确的协议字段拒收，在工具归因前处理；确凿超窗与禁止重放仍优先。
//   clientRestriction(errText) 服务端明确限制客户端的操作建议。空串表示继续正常错误处理。
//                              chat / responses:推理模型拒收 temperature / top_p(去掉并记住端点 + 模型)、缓存提示字段被拒。
//                              (url = 本次请求的端点:anthropic 把从 400 学到的 max_tokens 上限记在「端点 + 模型」名下)
//
// encodeMessages 还收 provider(可选,anthropic 据它决定思考方式)与 hasTools(这一发随后会不会 applyTools;anthropic 不带 tools
// 的请求里不许有 tool_use / tool_result 块,要改写成文字);另两种协议两个都不看。
// cacheUserPrefix 可选：临时提示追加前的最新 user 正文，Anthropic 将它与临时尾部拆块以保留跨回合缓存边界；另两种协议忽略。
// preferVolatileTail(model)：协议启用前缀缓存时，将非持久提示放到最新 user，避免重写第一条历史。

// 延迟绑定:{ makeId, redact, repairProviderHistoryPairing, repairProviderHistoryToolArgs },07-autonomy 顶层填充。
const ProviderWireHooks = {};

// Keep this allowlist shared by config normalization and request construction. Omission means "use the
// endpoint/model default"; selected values use the OpenAI-compatible fields for their respective APIs.
const PROVIDER_REASONING_EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
function providerReasoningEffort(provider) {
  const effort = String(provider && (provider.reasoningEffort || provider.reasoning_effort) || '').trim().toLowerCase();
  return PROVIDER_REASONING_EFFORTS.has(effort) ? effort : '';
}
// The level that is written down may not exist for this model (another one was chosen since): what is sent is what the menus show (04ic).
function applyProviderReasoningEffort(body, provider, apiStyle) {
  if (!body || typeof body !== 'object') return body;
  const wire = providerWireProtocol(apiStyle), effort = EffortLevels.settle(EffortLevels.of(provider, body.model, wire.id), providerReasoningEffort(provider));
  if (!effort) return body;
  wire.applyEffort(body, effort);
  return body;
}

// v1.7 — OpenAI Responses API request shaping (DeepSeek /v1/responses, Codex/agent oriented).
// Ruyi's provider engine keeps ONE normalized chat-shaped providerHistory (roles user/assistant/tool +
// assistant.tool_calls). The Responses protocol wants `input` ITEMS instead of `messages`, so we translate
// at request time (never mutating the stored history — multi-round tool loops keep working identically):
//   user        → { type:'message', role:'user', content:[{type:'input_text', text}] }
//   assistant   → optional {type:'reasoning',content:[{type:'reasoning_text',text}]} then
//                 { type:'message', role:'assistant', content:[{type:'output_text', text}] } (+ function_call items)
//   tool        → { type:'function_call_output', call_id, output }
//   system      → folded into `instructions` (the Responses equivalent of a leading system message)
// function tools are ALSO flattened: Responses uses { type:'function', name, description, parameters }
// (chat's nested { type:'function', function:{...} } shape is NOT accepted there).
function toResponsesContent(content) {
  // String → single input_text block. Parts array (vision) → text parts + input_image parts。图片 part 在此
  // 展平成 Responses 形 { type:'input_image', image_url:'data:…' }(OpenAI Responses 官方形状;DeepSeek
  // /responses 现也接受 input_image —— 2026-09 用户确认,旧注释「Responses 无图像输入」已过时)。
  // chat 形 {type:'image_url', image_url:{url}} 与 Responses 形都认;URI 实在取不出才降级为可见占位文本
  // (绝不静默丢图)。图片是否随消息发由上游闸住:这个模型看不了图(04ib)时根本不建 image part(09-workflow)。
  if (typeof content === 'string') return [{ type: 'input_text', text: content }];
  if (Array.isArray(content)) {
    const parts = [];
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      if (part.type === 'text' && typeof part.text === 'string') parts.push({ type: 'input_text', text: part.text });
      else if (part.type === 'input_text' && typeof part.text === 'string') parts.push({ type: 'input_text', text: part.text });
      else if (part.type === 'image_url' || part.type === 'input_image') {
        const raw = typeof part.image_url === 'string' ? part.image_url
          : (part.image_url && typeof part.image_url.url === 'string') ? part.image_url.url
          : (typeof part.input_image === 'string' ? part.input_image : '');
        if (raw) parts.push({ type: 'input_image', image_url: raw });
        else parts.push({ type: 'input_text', text: '[图片输入无法解析图像 URI，已替换为占位文本]' });
      }
    }
    return parts.length ? parts : [{ type: 'input_text', text: '' }];
  }
  return [{ type: 'input_text', text: String(content || '') }];
}
// Translate a chat-shaped providerHistory into Responses `input` items (see header note).
function buildResponsesInputItems(history) {
  const items = [];
  const paired = responsesHistoryWithCompleteToolPairs(history).history;
  for (const m of paired) {
    if (!m || typeof m !== 'object') continue;
    if (m.role === 'system' || m.role === 'developer') continue; // folded into instructions by the caller
    if (m.role === 'user') { items.push({ type: 'message', role: 'user', content: toResponsesContent(m.content) }); continue; }
    if (m.role === 'assistant') {
      // DeepSeek Responses is stateless and thinking mode is enabled by default. When tools are present it
      // requires every prior reasoning_text to be passed back; dropping it makes the next tool-loop request
      // fail with HTTP 400. Keep the normalized history chat-shaped, but project its reasoning_content into
      // a first-class Responses reasoning item immediately before the adjacent assistant/function_call items.
      // Messages stores its signed thinking plus a display copy. That copy is
      // not a Responses reasoning item. The same marker exists in old history.
      const reasoning = m.providerBlocks?.protocol !== 'anthropic' && typeof m.reasoning_content === 'string' ? m.reasoning_content : '';
      // 带签名或密文的思考条目按原样还给生成它的那条路由;只有文字的照旧现拼(summary 是官方必填字段,不带会被拒收)。
      if (m.providerBlocks?.protocol === 'responses' && !m.providerBlocks.retired && Array.isArray(m.providerBlocks.items)) items.push(...m.providerBlocks.items);
      else if (reasoning) items.push({ type: 'reasoning', summary: [], content: [{ type: 'reasoning_text', text: reasoning }] });
      const said = typeof m.content === 'string' ? m.content : '';
      if (said) items.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: said }] });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          if (!tc || tc.id == null) continue;
          items.push({ type: 'function_call', call_id: String(tc.id), name: (tc.function && tc.function.name) || '', arguments: (tc.function && tc.function.arguments) || '', ...toolCallExtras(tc) });
        }
      }
      continue;
    }
    if (m.role === 'tool') {
      if (m.tool_call_id != null) {
        items.push({ type: 'function_call_output', call_id: String(m.tool_call_id), output: typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '') });
      }
      continue;
    }
    items.push({ type: 'message', role: 'user', content: toResponsesContent(m.content) }); // unknown role → user
  }
  return items;
}
// Flatten chat-shaped function tools ({type:'function', function:{...}}) into Responses' flat shape.
// v1.8: Ruyi's local `web_search` function tool is MAPPED to the Responses SERVER-SIDE tool
// {type:'web_search'} (DeepSeek executes it; events web_search_call.* + output_item web_search_call) —
// but ONLY when the provider opts in via serverWebSearch:true (the DeepSeek preset ships it). This keeps
// the built-in LOCAL web_search (builtin/searxng/bing/brave/tavily/bocha/custom backends) as the FALLBACK
// for every other provider and for Responses endpoints that ignore server-side tool types (DeepSeek
// silently drops unsupported tools — an unconditional mapping would silently remove web_search there).
// DeepSeek ignores unknown builtin tool types, so only web_search is ever mapped; everything else keeps
// its historical flatten/passthrough behavior.
function toResponsesTools(tools, serverWebSearch) {
  if (!Array.isArray(tools)) return [];
  const out = [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    const flatName = t.type === 'function' ? (t.name || (t.function && t.function.name) || '') : '';
    if (serverWebSearch === true && flatName === 'web_search') {
      out.push({ type: 'web_search' });
      continue;
    }
    if (t.type === 'function') {
      const fn = t.function && typeof t.function === 'object' ? t.function : t;
      // Responses can normalize omitted strictness into all-required fields.
      // A synthetic subtitleStream:0 changes a whole-file read into a subtitle request.
      out.push({ type: 'function', name: fn.name || '', description: fn.description || '',
        parameters: fn.parameters || { type: 'object', properties: {} },
        ...(fn.name === 'file_read' && { strict: false }) });
    } else {
      out.push(t); // web_search etc. pass through verbatim
    }
  }
  return out;
}
// Responses strict pairing adapter. A bounded history projection (summary fitting, retry/reseed, or an
// interrupted subturn) can end after an assistant function_call but before its function_call_output.
// DeepSeek Responses rejects that otherwise useful prefix with HTTP 400 "No tool output found". Reuse the
// persisted-history repair primitive on a SHALLOW ARRAY COPY: missing outputs become explicit synthetic
// results before the next message/end, while the caller's auditable history stays byte-for-byte untouched.
function responsesHistoryWithCompleteToolPairs(history) {
  const paired = Array.isArray(history) ? history.slice() : [];
  // 参数铁律自愈同址施行(见 02-session-store.js)。与配对自愈不同,它是【就地】改消息对象的
  // ——— 浅拷贝共享同一批 message,故这一改会落到调用方的历史上。这是刻意的:把 arguments 改成
  // 当时实际执行用的 '{}' 正是我们想让它【持久】的终态(与配对自愈往数组里插合成回复不同,那种
  // 改写只该活在请求体投影里,所以那条仍严格只动副本)。
  const argsRepaired = ProviderWireHooks.repairProviderHistoryToolArgs(paired);
  return { history: paired, repaired: ProviderWireHooks.repairProviderHistoryPairing(paired) + argsRepaired };
}

// ── 协议无关的小件 ─────────────────────────────────────────────────────────────────────────────────────
// 模型清单:两种 OpenAI 协议都在 {v1}/models(Responses 的补全端点不加 /v1,清单端点照旧加)。
function providerWireModelsUrl(service) { return providerServiceUrl(service, '/models'); }
// 服务商侧响应 id(21-E0 辅助关联;请求侧 modelCallId 为主键,无 id 的端点保持空串)。
function providerWireResponseIdOf(evt) {
  if (evt && evt.response && typeof evt.response.id === 'string' && evt.response.id) return evt.response.id;
  if (evt && typeof evt.id === 'string' && evt.id && evt.type !== 'response.created') return evt.id;
  return '';
}
// 流式工具调用槽 → 返回值里的 toolCalls:空名滤掉、缺 id 现补;服务端工具(web_search_call)带原始 item 以便原样回传。
function providerWireToolCallsFromSlots(slots) {
  return slots.filter(t => t.name).map(t => {
    const base = { id: t.id || ProviderWireHooks.makeId('call'), name: t.name, rawArgs: t.ambiguous && !t.argsDone ? '…' : t.args || '{}' };
    if (t.serverSide) { base.serverSide = true; if (t.item) base.item = t.item; }
    if (t.extra) base.extra = t.extra;
    return base;
  });
}
// 非流式回体里「命中输出上限」的判据(105j):Responses 的 status:'incomplete',或 chat 的 finish_reason 是 length / max_*_tokens,
// 或 incomplete_details.reason 带同义词。reasoning-only 或截断的回体不许被误报成普通的空回复。
function providerWireIncomplete(payload, statusIncomplete) {
  const finish = payload && payload.choices && payload.choices[0] && payload.choices[0].finish_reason;
  const reason = String(payload && payload.incomplete_details && payload.incomplete_details.reason || '').toLowerCase();
  return statusIncomplete || providerWireOutputLimited(finish) || /max[_-](?:output|completion)[_-]tokens|length/.test(reason);
}
// 解码器交回的 finishReason 是否表示「命中输出上限被截断」:responses / anthropic 已归一成 'length',chat 原样透传
// (多数是 length,个别端点写 max_tokens / max_output_tokens)。09 据此不执行参数被截断的工具调用、并提示回答不完整。
function providerWireOutputLimited(finishReason) {
  return /^(?:length|max[_-](?:output|completion)?[_-]?tokens)$/.test(String(finishReason || '').toLowerCase());
}
// 另两种「回答没说完」的原因,各自要不同的人话,不能和输出上限混成「达到输出上限,发继续」(那对它们是错的建议):
//   · content_filter:服务商的内容安全策略拦下了回答(chat 的 finish_reason 原样透传;Responses 的 incomplete_details.reason 同名,解码器归一成它);
//   · context_exceeded:上下文窗口满了(Anthropic 的 stop_reason:model_context_window_exceeded,解码器归一成它)—— 发「继续」只会让窗口更满。
function providerWireContentFiltered(finishReason) {
  return String(finishReason || '').toLowerCase() === 'content_filter';
}
function providerWireContextExceeded(finishReason) {
  return /^(?:model_)?context_(?:(?:length|window)_)?exceeded$/i.test(String(finishReason || ''));
}
// Responses 的 incomplete 原因单列上下文与内容拦截，输出上限和缺省仍是 length。
function responsesIncompleteFinishReason(reason) {
  if (providerWireContextExceeded(reason)) return 'context_exceeded';
  return /content[_-]?filter/i.test(String(reason || '')) ? 'content_filter' : 'length';
}
function providerWireFailureDetail(payload) {
  const e = payload && payload.error;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') return String(e.message || e.code || e.type || 'provider error');
  return '';
}
// 流内错误(chat 的顶层 {error:{…}} 帧、finish_reason:'error';Responses 的 type:'error' 事件)→ finish() 的 httpError 文本。
// 与 04i-provider-anthropic 的 anthropicStreamErrorText 同形:还没吐出任何内容、且能认出状态码时报成 'HTTP <status>: …'
// (等价于首字节前的失败:429 走瞬时重试、400 超窗走强压重试,都不会重放已显示的内容);已经吐过内容则报成流内错误,
// 不带状态码(调用方据此不重试 —— 防重放)。数字 code / status 优先,其次认 OpenAI 系的几个字符串 code / type。
const OPENAI_STREAM_ERROR_STATUS = Object.freeze({
  rate_limit_exceeded: 429, rate_limit_error: 429, insufficient_quota: 429,
  server_error: 500, internal_error: 500, service_unavailable: 503, overloaded: 503,
  context_length_exceeded: 400, invalid_request_error: 400,
  invalid_api_key: 401, authentication_error: 401, permission_error: 403, permission_denied: 403, access_denied: 403,
  insufficient_balance: 402, billing_error: 402, Arrearage: 402,
});
function providerWireStreamErrorText(err, emitted, label) {
  const e = err && typeof err === 'object' ? err : { message: err == null ? '' : String(err) };
  const numeric = [e.status, e.code, e.status_code].map(Number).find(n => Number.isInteger(n) && n >= 400 && n <= 599);
  const status = numeric || OPENAI_STREAM_ERROR_STATUS[String(e.code || '')] || OPENAI_STREAM_ERROR_STATUS[String(e.type || '')] || 0;
  const kind = String(e.code || e.type || 'error');
  const msg = String(e.message || '');
  const detail = kind + (msg ? ': ' + ProviderWireHooks.redact(msg.slice(0, 400)) : '');
  return !emitted && status ? 'HTTP ' + status + ': ' + detail : (label || 'Provider stream error') + ': ' + detail;
}
// 两种协议共用的回体外壳字段。
function providerWireDecoded(payload, core) {
  return {
    ...core,
    failed: String(payload && payload.status || '').toLowerCase() === 'failed' || Boolean(core && core.failureText),
    failedDetail: providerWireFailureDetail(payload) || (core && core.failureText ? String(core.failureText) : ''),
    failureText: (core && core.failureText) || '',
    incompleteReason: String(payload && payload.incomplete_details && payload.incomplete_details.reason
      || (payload && payload.choices && payload.choices[0] && payload.choices[0].finish_reason) || 'output limit'),
    usage: (payload && payload.usage) || null,
    responseId: (payload && (payload.id || (payload.response && payload.response.id))) || '',
  };
}

// ── chat(OpenAI Chat Completions)──────────────────────────────────────────────────────────────────────
// 非流式取字(58 号批 1 统一 06/05/07/10 四份的口径):content 是字符串,或 OpenAI 多模态形的 parts 数组(拼各 part 的 text)。
function chatCompletionText(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) return msg.content.map(part => part && typeof part.text === 'string' ? part.text : '').join('');
  return '';
}
// 没配推理解析器的本机服务(部分 vLLM / LM Studio / Ollama 模型)把思考写在正文开头的 <think>…</think> 里:修前它被当成回答显示,
// 还在之后每次请求里原样带回去。只认【开头】那一段,正文中间出现的同名标签不动。返回 (片段, 是否到头) → { think, said }。
function leadingThinkSplitter() {
  let state = 'start', held = '';
  const answer = piece => {
    if (state !== 'gap') return piece;
    const rest = piece.replace(/^\s+/, '');   // 结束标签后面的空行不算正文
    if (rest) state = 'answer';
    return rest;
  };
  return (piece, end) => {
    if (state === 'answer' || state === 'gap') return { think: '', said: answer(piece) };
    held += piece;
    if (state === 'start') {
      const head = held.trimStart();
      if (!end && head.length < 7 && '<think>'.startsWith(head)) return { think: '', said: '' };
      if (!head.startsWith('<think>')) { state = 'answer'; return { think: '', said: held }; }
      state = 'think'; held = head.slice(7);
    }
    const close = held.indexOf('</think>');
    if (close >= 0) { state = 'gap'; return { think: held.slice(0, close), said: answer(held.slice(close + 8)) }; }
    let keep = 0;   // 结束标签可能切在两片之间:尾巴像它的开头就先扣着
    if (!end) for (let n = Math.min(7, held.length); n > 0 && !keep; n--) if ('</think>'.startsWith(held.slice(-n))) keep = n;
    const think = held.slice(0, held.length - keep);
    held = held.slice(held.length - keep);
    return { think, said: '' };
  };
}
function chatReplyError(reply) {
  const base = reply?.base_resp;
  return reply?.error || (Number(base?.status_code) > 0 && !reply.choices?.length ? { code: base.status_code, message: base.status_msg } : null);
}
function decodeChatCompletion(j) {
  const ch = j && j.choices && j.choices[0];
  const msg = ch && ch.message;
  // E6:推理链两种拼法都认(reasoning_content / reasoning)。
  const declared = (msg && typeof msg.reasoning_content === 'string' && msg.reasoning_content) || (msg && typeof msg.reasoning === 'string' && msg.reasoning) || '';
  const toolCalls = Array.isArray(msg && msg.tool_calls)
    ? msg.tool_calls.map(tc => ({ id: tc.id || ProviderWireHooks.makeId('call'), name: tc.function && tc.function.name, rawArgs: (tc.function && tc.function.arguments) || '{}', ...(toolCallExtras(tc) ? { extra: toolCallExtras(tc) } : {}) })).filter(t => t.name)
    : [];
  // 拒答(refusal)也是给用户看的话:修前没人认它,用户只看到「空回复,再发一次」。
  const refusal = msg && typeof msg.refusal === 'string' ? msg.refusal : '';
  const split = leadingThinkSplitter()(chatCompletionText(msg), true);
  const outText = split.said + refusal;   // 局部量不叫 text(见头注:裸 text 会凭空造出 04i → 00-boot 的边)
  const reasoning = declared + split.think;
  // 200 回体里装着错误:顶层 {error}(网关额度用尽 / 上游出错常这样回,没有 choices)、choices[0].error、finish_reason:'error'(OpenRouter 等)。
  // 与流式解码器同一口径:没有任何正文 / 工具调用时,或 finish_reason 明说 error 时才算失败(有 choices 且有内容的回体里夹一个 error 字段不算)。
  const finishErr = String(ch && ch.finish_reason || '').toLowerCase() === 'error';
  const errObj = chatReplyError(j) || (ch && ch.error) || (finishErr ? { type: 'error', message: 'finish_reason=error' } : null);
  const failureText = errObj && ((!outText.trim() && !toolCalls.length) || finishErr) ? providerWireStreamErrorText(errObj, false, 'Provider error') : '';
  return providerWireDecoded(j, { text: outText, reasoning, toolCalls, finishReason: failureText ? 'error' : refusal ? 'content_filter' : (ch && ch.finish_reason), incomplete: providerWireIncomplete(j, false), failureText, ...(split.think && !declared ? { reasoningInline: true } : {}),
    ...replayExtras(mergeReasoningDetails([], msg && msg.reasoning_details), msg && msg.extra_content) });
}
// chat 流式:choices[0].delta 的 content / reasoning_content(或 reasoning)/ tool_calls 分片;终止靠分帧层的 [DONE]。
function createChatStreamDecoder({ onEvent, markUsage, onProgress }) {
  let outText = '', reasoning = '', finishReason = null, providerResponseId = '', streamError = '', emitted = false, refused = false;
  const splitThink = leadingThinkSplitter();
  const reasoningDetails = []; let extraContent = null;   // 要原样带回的(签名等),见 04ha
  let declaredReasoning = false, inlineReasoning = false;
  // emitted 也算思考:它已经显示给用户了,之后的流内错误再带状态码就会整发重打、把思考重放一遍。
  const think = piece => { if (piece) { reasoning += piece; emitted = true; onEvent({ type: 'thinking_delta', text: piece }); } };
  const say = piece => { if (piece) { outText += piece; emitted = true; onEvent({ type: 'assistant_delta', text: piece }); } };
  const content = (piece, end) => { const part = splitThink(piece, end); if (part.think) inlineReasoning = true; think(part.think); say(part.said); };
  // 用量:有的服务商在【每一帧】都带累计 usage(不止 include_usage 的末帧)。逐帧 markUsage 会把同一次调用记好几遍
  // (调用方按次累加 input/output),所以只记最后一份、在 finish() 里报一次。
  let lastUsage = null;
  // E1: accumulate streamed tool_calls into SLOTS keyed primarily by tool_call id. A delta carrying a
  // non-empty id opens (or re-selects) that call's slot; a delta with only an index selects/creates the slot
  // for that index; a delta with neither keeps writing to the CURRENT slot. This "non-empty id => open/select
  // a slot, otherwise keep writing the current slot" state machine keeps multiple PARALLEL tool_calls
  // independent even when the provider omits `index` on the delta fragments (some vLLM/Ollama/self-hosted
  // endpoints do). The old code forced every index-less delta into acc[0], splicing distinct calls' names
  // ("file_readfile_write") and arguments into one corrupt, unparseable blob.
  const slots = []; // { id, index, name, args } in first-seen order
  let curSlot = null;
  const provisional = []; // index-only and id-only fragments can alternate before the pair is known
  const joinSlot = (s, part) => {
    s.args = s.args && part.args ? provisional.filter(p => p.slot === s || p.slot === part).map(p => p.args).join('') : s.args + part.args;
    if (part.extra) s.extra = { ...s.extra, ...part.extra };
  };
  const selectSlot = tc => {
    // Priority 1: an explicit, non-empty id is the authoritative call identity -> find-or-create by id
    // (idempotent whether the provider sends the id once at the start or repeats it on every fragment).
    if (typeof tc.id === 'string' && tc.id) {
      let s = slots.find(x => x.id === tc.id);
      const pending = tc.index != null && slots.findLast(x => !x.id && x.index === tc.index);
      if (!s && pending) { s = pending; s.id = tc.id; }
      if (!s) { s = { id: tc.id, index: tc.index ?? null, name: '', args: '' }; slots.push(s); }
      if (tc.index != null && s.index == null) {
        s.index = tc.index;
        if (pending && !pending.name) { joinSlot(s, pending); slots.splice(slots.indexOf(pending), 1); }
      }
      curSlot = s; return s;
    }
    // Priority 2: no id but an explicit index -> find-or-create by index (the standard OpenAI shape where
    // continuation fragments carry only the index). 同一个 index 可能先后开过几个槽(Gemini 兼容端点给每个并行调用
    // 都发 index:0、各带不同 id):只带 index 的续片属于【最近开的】那个槽,不是第一个。
    if (tc.index != null) {
      let s = slots.findLast(x => x.index === tc.index);
      // 不给 id、每个并行调用又都写 index:0 的(早期的 Gemini 兼容端点):上一个的参数已经是完整的 JSON,又来一个带名字的,就是下一个调用。
      if (!s || !s.id && tc.function?.name && s.name && /^\s*\{/.test(String(tc.function.arguments || '')) && safeJsonObject(s.args)) { s = { id: '', index: tc.index, name: '', args: '' }; slots.push(s); }
      curSlot = s; return s;
    }
    // Priority 3: neither id nor index -> keep writing to the current slot (open a first default slot if this
    // is the very first fragment).
    if (!curSlot) { curSlot = { id: '', index: null, name: '', args: '' }; slots.push(curSlot); }
    return curSlot;
  };
  return {
    over: () => Boolean(finishReason),
    feed(evt) {
      if (!providerResponseId) providerResponseId = providerWireResponseIdOf(evt);
      if (evt.usage) lastUsage = joinUsage(lastUsage, evt.usage);
      // 流内错误帧(上游中途失败时网关/代理常这样收尾,有的还跟一个 [DONE]):终止流,交给调用方的 httpError 路径。
      // 修前它被当成普通帧忽略,半截回答被当作成功落盘。
      const error = chatReplyError(evt);
      if (error && !evt.choices?.length) { streamError = providerWireStreamErrorText(error, emitted); return true; }
      const ch = evt.choices && evt.choices[0];
      if (!ch) return false;
      if (ch.finish_reason) finishReason = ch.finish_reason;
      const delta = ch.delta;
      if (delta) {
        const reason = (typeof delta.reasoning_content === 'string' && delta.reasoning_content) || (typeof delta.reasoning === 'string' && delta.reasoning) || '';
        if (reason) { declaredReasoning = true; think(reason); }
        if (typeof delta.content === 'string' && delta.content) content(delta.content, false);
        if (delta.reasoning_details) mergeReasoningDetails(reasoningDetails, delta.reasoning_details);
        if (delta.extra_content && typeof delta.extra_content === 'object') extraContent = { ...extraContent, ...delta.extra_content };
        if (typeof delta.refusal === 'string' && delta.refusal) { refused = true; say(delta.refusal); }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            if (tc.id || tc.function?.name || tc.function?.arguments) onProgress?.();
            const slot = selectSlot(tc), extra = toolCallExtras(tc);
            if (extra) slot.extra = { ...slot.extra, ...extra };
            emitted = true;
            // 有的端点每一片都重复完整的 function.name:与已拼出的名字相同就不再追加(否则成了 file_readfile_read);
            // 真正分片的名字('file_' + 'read')每片不同,照旧拼接。
            if (tc.function?.name && tc.function.name !== slot.name) slot.name += tc.function.name;
            const args = tc.function?.arguments;
            if (typeof args === 'string' && args) {
              if (slot.index == null || !slot.id && !slot.name) provisional.push({ slot, args });
              slot.args += args;
            }
          }
        }
      }
      // finish_reason:'error'(vLLM 等在生成中途出错时这样收尾):同样是失败,不是一个正常结束的回答。
      if (String(ch.finish_reason || '').toLowerCase() === 'error' && !streamError) {
        streamError = providerWireStreamErrorText(ch.error || evt.error || { type: 'error', message: 'finish_reason=error' }, emitted);
      }
      return false;
    },
    finish() {
      if (lastUsage) { markUsage(lastUsage); lastUsage = null; }
      content('', true);
      // Only unmatched index fragments use position. An explicit id can arrive after the arguments.
      const opened = slots.filter(s => s.name || s.id);
      for (const part of slots) if (!part.name && !part.id && Number.isInteger(part.index)) {
        const s = opened[part.index];
        if (s?.name && s.index == null && !safeJsonObject(s.args)) joinSlot(s, part);
      }
      const out = { text: outText, reasoning, finishReason: streamError ? 'error' : refused ? 'content_filter' : finishReason, toolCalls: providerWireToolCallsFromSlots(slots), providerResponseId, ...(inlineReasoning && !declaredReasoning ? { reasoningInline: true } : {}), ...replayExtras(reasoningDetails, extraContent) };
      if (streamError) out.httpError = streamError;
      return out;
    },
  };
}

// 有的中转站在中途那一帧报了缓存命中,最后一帧只剩总数。最后一帧说了算(0 也算),它没提的命中数留着;不然整发都按原价记账。
function joinUsage(was, now) {
  const hit = ProviderWireHooks.cachedInputTokensFromUsage(now, null) == null ? ProviderWireHooks.cachedInputTokensFromUsage(was, null) : null;
  return hit == null ? now : { ...now, prompt_tokens_details: { ...now.prompt_tokens_details, cached_tokens: hit } };
}

// ── responses(OpenAI Responses API,DeepSeek /responses)───────────────────────────────────────────────
// Instructions:显式给的优先;否则取首条 system 的正文;foldSystem 时再把历史里后插的 system/developer 规则(非空、与首条不同)
// 以空行接上 —— Responses 没有 chat 的多 system-message 通道,不折就会被 buildResponsesInputItems 丢掉(06 起草/JSON 修复/
// 记忆审稿人的严格协议就在后插的 system 里)。
function responsesInstructions(messages, foldSystem) {
  const list = Array.isArray(messages) ? messages : [];
  const lead = list[0] && (list[0].role === 'system' || list[0].role === 'developer') ? String(list[0].content || '') : '';
  if (!foldSystem) return lead;
  const extras = list.slice(1)
    .filter(m => m && (m.role === 'system' || m.role === 'developer') && String(m.content || '').trim())
    .map(m => String(m.content).trim())
    .filter(rule => rule !== lead);
  return [lead, ...extras].join('\n\n');
}
function responsesOutputText(payload) {
  // Some compatible gateways flatten non-streamed output. Do not combine
  // this mirror with typed output or override a failure/incomplete status.
  if (payload?.status==='completed' && !payload.error && !payload.output?.length && typeof payload.output_text==='string')
    return payload.output_text;
  let out = '';
  for (const item of (Array.isArray(payload && payload.output) ? payload.output : [])) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part && (part.type === 'output_text' || part.type === 'input_text') && typeof part.text === 'string') out += part.text;
    }
  }
  return out;
}
// v1.7 (Responses API): a non-streamed response body is a `response` object with an `output` item list
// (message / function_call / reasoning…), NOT chat's {choices:[{message}]}.
// response.failed(流式事件 / 非流式回体共用):无 error 详情也置错误;文本过 redact() 防恶意服务商在 error 里回显密钥;
// 错误含 context / length / token 语义时带 HTTP 400 前缀,让 45b 强压重试能识别(对抗轮 P1-3 / P2-1 / P2-3)。
function responsesFailedText(resp, emitted = false) {
  const err = resp && (resp.error || resp.last_error);
  // 错误文案可能只有“缩短请求”，保留超窗码供重试分类。
  const em = providerWireContextExceeded(err?.code) ? [err.code, err.message].filter(Boolean).join(' ')
    : (err && (err.message || err.code)) || (err && typeof err === 'object' ? JSON.stringify(err) : String(err || ''));
  const said = 'Responses failed' + (em ? ': ' + ProviderWireHooks.redact(String(em).slice(0, 400)) : ' (no error detail)');
  // 先看错误码:限流的话里也有「tokens per min」,修前被当成超出上下文、报成 HTTP 400,一次限流就把长任务停在那里。已经吐过字的不带状态码(不重放)。
  const status = OPENAI_STREAM_ERROR_STATUS[String((err && err.code) || '')] || OPENAI_STREAM_ERROR_STATUS[String((err && err.type) || '')] || 0;
  if (status && status !== 400) return emitted ? said : 'HTTP ' + status + ': ' + said;
  return /context|length|token/i.test(said) ? 'HTTP 400: ' + said : said;
}
// 拒答在 message 项里是单独一种 part({type:'refusal', refusal}),不在 output_text 里。
function responsesRefusalText(payload) {
  return (Array.isArray(payload?.output) ? payload.output : []).flatMap(item => (item?.type === 'message' && Array.isArray(item.content) ? item.content : []))
    .map(part => (part?.type === 'refusal' && typeof part.refusal === 'string' ? part.refusal : '')).join('');
}
function responsesReasoningText(item) {
  return (item?.type === 'reasoning' && Array.isArray(item.content) ? item.content : [])
    .map(p => p?.type === 'reasoning_text' && typeof p.text === 'string' ? p.text : '').join('');
}
// Some gateways put partial work only on the failure frame. Keep the fact, never dispatch those calls.
function responsesHasWork(item) {
  if (/_call$/.test(item?.type || '')) return true;
  if (item?.type === 'reasoning' && (item.signature || item.encrypted_content || Array.isArray(item.summary) && item.summary.some(part => part?.text))) return true;
  return Array.isArray(item?.content) && item.content.some(part => part?.text || part?.refusal);
}
function decodeResponsesCompletion(j) {
  const out = Array.isArray(j && j.output) ? j.output : [];
  const refusal = responsesRefusalText(j);
  let reasoning = '';
  const toolCalls = [], sealed = [];
  for (const item of out) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'function_call') {
      toolCalls.push({ id: item.call_id || ProviderWireHooks.makeId('call'), name: item.name, rawArgs: (typeof item.arguments === 'string' && item.arguments) ? item.arguments : '{}', ...(toolCallExtras(item) ? { extra: toolCallExtras(item) } : {}) });
      continue;
    }
    if (item.type === 'reasoning') {
      if (item.signature || item.encrypted_content) sealed.push(item);
      reasoning += responsesReasoningText(item);
    }
  }
  const status = j && j.status;
  const failureText = String(status || '').toLowerCase() === 'failed' ? responsesFailedText(j)
    : j?.error && !out.length ? providerWireStreamErrorText(j.error, false, 'Provider error') : '';
  return providerWireDecoded(j, {
    text: responsesOutputText(j) + refusal, reasoning, toolCalls: toolCalls.filter(t => t.name),
    finishReason: status === 'incomplete' ? responsesIncompleteFinishReason(j.incomplete_details && j.incomplete_details.reason) : (status === 'failed' ? 'error' : refusal ? 'content_filter' : 'stop'),
    incomplete: providerWireIncomplete(j, String(status || '').toLowerCase() === 'incomplete'),
    failureText, ...(failureText && out.some(responsesHasWork) ? { hadOutput: true } : {}),
    ...(sealed.length ? { providerBlocks: { protocol: 'responses', items: sealed } } : {}),
  });
}
// ── OpenAI Responses API stream (DeepSeek /v1/responses) ────────────────────────────────────────
// Events: response.created | response.in_progress | response.output_item.added/done |
// response.content_part.added/done | response.reasoning_text.delta/done | response.output_text.delta/done |
// response.function_call_arguments.delta/done | response.completed | response.incomplete | response.failed.
// No `data: [DONE]` — the stream ends on response.completed/incomplete/failed.
function createResponsesStreamDecoder({ onEvent, markUsage, onProgress }) {
  let outText = '', reasoning = '', finishReason = null, providerResponseId = '', responsesFailedError = '', emitted = false, refused = false;
  const sealedItems = [];   // 带签名 / 密文的思考条目,原样带回
  // 服务端搜索后有正文(流式片段或最终输出里的后续消息)才算同轮作答。否则工具循环仍需回传搜索项。
  let serverCallSeen = false, textAfterServerCall = false, partialWork = false;
  // 用量只记最后一份、finish() 报一次(同 chat:中途事件自带的 usage 与终止事件的 usage 是同一次调用的累计值,
  // 逐个 markUsage 会重复计费);incomplete / failed 的回体也带 usage,照样要记(截断的那一发同样花了钱)。
  let lastUsage = null;
  const slots = [];
  let textStart;
  // A missing ID stays empty until it arrives on the wire or we dispatch the call.
  const slotForItem = (itemId, callId) => (callId && slots.find(x => x.id === callId)) || (itemId && slots.find(x => x.itemId === itemId)) || null;
  const pairedSlot = (itemId, callId, s = slotForItem(itemId, callId)) => {
    if (s?.provisional && itemId && callId) {
      if (s.itemId !== itemId || s.id !== callId) {
        s[s.provisional] = '';
        s.args = ''; s.argsDone = false; s.ambiguous = true;
      }
      s.provisional = null;
    }
    return s;
  };
  const searchSlot = (id, index) => {
    const known = id && slots.find(x => x.serverSide && x.id === id);
    if (known) return known;
    const matches = slots.filter(x => {
      if (!x.serverSide || id && x.id) return false;
      if (index == null) return !id && !x.args;
      return x.index === index || !id && !x.id && x.index == null;
    });
    return matches.length === 1 && matches[0];
  };
  let pending = [];
  const identifies = (e, item, index) => e.item_id && e.item_id === item.id || e.call_id && e.call_id === item.call_id
    || !e.item_id && !e.call_id && index != null && e.output_index === index;
  const argumentSlot = evt => {
    const { item_id, call_id, output_index } = evt;
    // A lost delta can leave valid JSON on either call. A shared index alone cannot contradict an ID.
    const named = slotForItem(item_id, call_id);
    if (named && (evt.delta || named.itemId && item_id && named.itemId !== item_id)) {
      const others = slots.filter(x => x !== named && (item_id && x.itemId === item_id
        || output_index != null && named.index !== output_index && x.index === output_index));
      if (others.length) {
        for (const x of [named, ...others]) if (!x.serverSide && !x.argsDone) x.ambiguous = true;
        return;
      }
    }
    let s = pairedSlot(item_id, call_id, named);
    if (!s) {
      const calls = slots.filter(x => !x.serverSide && !x.argsDone && !x.unfinished);
      const indexed = output_index != null && slots.some(x => x.index === output_index);
      const candidates = indexed ? calls.filter(x => x.index === output_index) : calls;
      const matches = candidates.filter(x => (indexed || output_index == null || x.index == null)
        && (!item_id || !x.itemId) && (!call_id || !x.id) && (!evt.name || !x.name || x.name === evt.name));
      if (matches.length !== 1) {
        if (!matches.length && !indexed && (item_id || call_id || output_index != null)) pending.push(evt);
        // An unassigned fragment must not leave an executable default or a plausible partial object.
        for (const call of matches.length ? matches : candidates) call.ambiguous = true;
        return;
      }
      s = matches[0];
      if (s.ambiguous && !indexed) return;
      // Elimination alone cannot establish a new ID against a later explicit pairing.
      if (!indexed && (item_id || call_id)) s.provisional = item_id ? 'itemId' : 'id';
    }
    if (s.serverSide) return;
    const wrongItem = item_id && (s.itemId ? s.itemId !== item_id : slots.some(x => x.itemId === item_id));
    if (wrongItem || call_id && s.id && s.id !== call_id || evt.name && s.name && s.name !== evt.name) {
      if (evt.delta || !s.args) s.ambiguous = true;
      return;
    }
    // Any one of the three identifiers can arrive after the opening.
    s.index ??= output_index;
    s.itemId ||= item_id || '';
    s.id ||= call_id || '';
    return s;
  };
  const completeArgs = (s, args) => {
    if (!s || s.argsDone || typeof args !== 'string' || !args) return;
    const plain = providerToolArgsUnwrapped(args);
    if (s.ambiguous || s.args && s.args !== args) {
      if (!/^\s*\{\s*"/.test(plain) || !safeJsonObject(plain)) return;
      const prior = providerToolArgsUnwrapped(s.args);
      if (!s.ambiguous && safeJsonObject(prior)) {
        // Missing deltas leave a subsequence, possibly with several gaps. Keep equivalent spellings for the loop guard.
        const before = JSON.stringify(JSON.parse(prior)), after = JSON.stringify(JSON.parse(plain));
        let i = 0;
        for (let j = 0; j < after.length && i < before.length; j++) if (before[i] === after[j]) i++;
        if (after.length <= before.length || i < before.length) { s.argsDone = true; return; }
      }
    }
    s.args = args; s.argsDone = safeJsonObject(plain); emitted = true;
  };
  const openSlot = (item, index, recovered = false) => {
    const s = { id: item.call_id || '', itemId: item.id || '', index, name: item.name || '', args: '', recovered };
    slots.push(s);
    pending = pending.filter(e => {
      if (!identifies(e, item, index)) return true;
      if (e.item_id && e.item_id !== s.itemId || e.call_id && e.call_id !== s.id || e.name && e.name !== s.name) {
        s.ambiguous = true;
        return true; // The other ID may identify a second call that has yet to open.
      }
      if (e.delta && !s.argsDone) s.args += e.delta;
      else completeArgs(s, e.arguments);
      return false;
    });
    return s;
  };
  const decoder = {
    feed(evt) {
      if (!providerResponseId) providerResponseId = providerWireResponseIdOf(evt);
      if (evt && evt.usage) lastUsage = joinUsage(lastUsage, evt.usage); // some events carry usage directly
      const t = evt && evt.type;
      if (t === 'response.web_search_call.searching'
          || (t === 'response.output_item.added' || t === 'response.output_item.done') && responsesHasWork(evt.item)
          || (t === 'response.function_call_arguments.delta' || t === 'response.reasoning_summary_text.delta') && evt.delta
          || t === 'response.function_call_arguments.done' && evt.arguments
          || (t === 'response.output_text.done' || t === 'response.reasoning_text.done') && evt.text) partialWork = true;
      // 思考项的开合不算输出:它一到就算「已开始」的话,之后只有心跳的长思考会被空闲看门狗在 10 分钟时掐掉(见 07 heartbeatUntil)。
      if ((t === 'response.output_item.added' || t === 'response.output_item.done') && evt.item && evt.item.type !== 'reasoning'
          || (t === 'response.function_call_arguments.delta' || t === 'response.reasoning_summary_text.delta') && evt.delta
          || t === 'response.web_search_call.searching') onProgress?.();
      if (t === 'response.output_item.added' && evt.item && evt.item.type === 'function_call') {
        // A function_call output item opens/selects its slot (call_id + name), arguments stream separately.
        // 对抗轮(P1-2):以 call_id 为主键选槽 —— 并行 function_call 是常态(官方文档 parallel_tool_calls 忽略
        // = 始终开启),delta 事件自带 item_id,必须按 item_id 路由参数,不能依赖"最后 added 的槽"(交错事件序会错配)。
        const fc = evt.item;
        const id = fc.call_id || '';
        const s = id && slots.find(x => x.id === id);
        if (!s) openSlot(fc, evt.output_index);
        else if (fc.name) s.name += fc.name;
        return false;
      }
      // v1.8: a web_search_call output item is a SERVER-SIDE tool invocation (DeepSeek /responses executes
      // the search itself). Surface it as a toolCall named 'web_search' with serverSide:true so the tool
      // loop knows NOT to execute it locally; the raw item is carried back to the next request's `input`
      // (DeepSeek restores the search results server-side). status/output arrive on the .done event.
      if (t === 'response.output_item.added' && evt.item && evt.item.type === 'web_search_call') {
        const id = evt.item.id || '';
        if (!id || !slots.some(x => x.serverSide && x.id === id)) {
          slots.push({ id, index: evt.output_index, name: 'web_search', args: '', itemId: id, serverSide: true, item: evt.item });
          textAfterServerCall = false;
        }
        serverCallSeen = true;
        return false;
      }
      if (t === 'response.output_item.done' && evt.item && evt.item.type === 'web_search_call') {
        const ws = evt.item;
        const id = ws.id || '';
        const s = searchSlot(id, evt.output_index);
        if (s) {
          if (id) s.id = s.itemId = id;
          s.item = ws; // keep the FULL item so it can be echoed back verbatim (server restores the results)
          // v1.8.1: DeepSeek's web_search_call carries the query under `action` (NOT the OpenAI-doc shape
          // `output.query`/`output.search_terms` — the real item has NO `output` field at all):
          //   { type:'web_search_call', id, status, action:{ type:'search', queries:[...] } }
          //   { type:'web_search_call', id, status, action:{ type:'open_page', url } }
          // Parse both so the UI shows the REAL search terms / opened URL instead of an empty placeholder.
          // 百炼 / OpenAI 官方形状另有两样:单数 `action.query`(字符串),与 `action.sources`([{type:'url',url}])—— 修前只认
          // queries / url,于是这类端点的卡片永远是占位词「服务端搜索」,命中的来源也一条看不见。
          const action = ws.action && typeof ws.action === 'object' ? ws.action : null;
          let q = '';
          let sources = [];
          if (action) {
            if (Array.isArray(action.queries)) q = action.queries.filter(Boolean).join(' | ');
            else if (typeof action.query === 'string') q = action.query;
            else if (typeof action.url === 'string') q = action.url;
            if (Array.isArray(action.sources)) {
              sources = action.sources.map(x => (typeof x === 'string' ? x : (x && typeof x.url === 'string' ? x.url : ''))).filter(Boolean).slice(0, 20);
            }
          }
          s.args = JSON.stringify({ status: ws.status || '', actionType: (action && action.type) || '', query: q, ...(sources.length ? { sources } : {}) });
        }
        serverCallSeen = true;
        return false;
      }
      if (t === 'response.function_call_arguments.delta' && typeof evt.delta === 'string' && evt.delta) {
        const target = argumentSlot(evt);
        if (!target || target.argsDone) return false;
        target.args += evt.delta;
        emitted = true;
        return false;
      }
      if (t === 'response.function_call_arguments.done' && typeof evt.arguments === 'string') {
        completeArgs(argumentSlot(evt), evt.arguments);
        return false;
      }
      if (t === 'response.output_item.done' && evt.item && evt.item.type === 'function_call') {
        const fc = evt.item;
        let s = pairedSlot(fc.id, fc.call_id);
        if (s && !s.id && fc.call_id && fc.id === s.itemId) s.id = fc.call_id;
        if (s?.serverSide) return false;
        if (s && (fc.call_id && s.id !== fc.call_id || fc.name && s.name && s.name !== fc.name)) {
          if (!s.args) s.unfinished = true;
          return false;
        }
        if (fc.status && fc.status !== 'completed') {
          if (s && !s.confirmed && (!s.unfinished || s.unfinished === 'in_progress')) s.unfinished = fc.status;
          return false;
        }
        // 只发 .done 不发 .added 的端点:在这里开槽(与 added 同形)。
        if (!s) s = openSlot(fc, evt.output_index, true);
        if (!s.name && fc.name) s.name = fc.name;
        const extra = toolCallExtras(fc);
        if (extra) s.extra = { ...extra, ...s.extra };
        const matches = (fc.call_id || '') === s.id && fc.name === s.name && (!fc.id || !s.itemId || fc.id === s.itemId);
        if (matches || !s.args && !s.ambiguous) completeArgs(s, fc.arguments);
        s.argsDone ||= !s.ambiguous && safeJsonObject(providerToolArgsUnwrapped(s.args));
        if (s.unfinished === 'in_progress' && fc.status === 'completed' && matches && s.argsDone && fc.arguments === s.args) s.unfinished = false;
        s.confirmed = s.argsDone && !s.unfinished;
        return false;
      }
      if (t === 'response.output_item.done' && evt.item?.type === 'reasoning' && (evt.item.signature || evt.item.encrypted_content)) {
        const r = evt.item;
        if (!sealedItems.some(x => r.id && x.id ? r.id === x.id : (r.signature || r.encrypted_content) === (x.signature || x.encrypted_content))) sealedItems.push(r);
        return false;
      }
      if (t === 'response.reasoning_text.delta' && typeof evt.delta === 'string' && evt.delta) {
        reasoning += evt.delta; emitted = true; onEvent({ type: 'thinking_delta', text: evt.delta }); return false;
      }
      if ((t === 'response.output_text.delta' || t === 'response.refusal.delta') && typeof evt.delta === 'string' && evt.delta) {
        if (t === 'response.refusal.delta') refused = true;
        if (!outText) textStart = evt;
        outText += evt.delta; emitted = true; onEvent({ type: 'assistant_delta', text: evt.delta });
        if (serverCallSeen) textAfterServerCall = true;
        return false;
      }
      if (t === 'response.completed') {
        // Recover only the missing suffix. After a streamed search, use item order to exclude earlier messages.
        const resp = evt.response;
        if (resp?.error || resp?.status && resp.status !== 'completed') {
          slots.length = 0;
          return decoder.feed({ type: resp.status === 'incomplete' ? 'response.incomplete' : 'response.failed', response: resp });
        }
        const output = Array.isArray(resp?.output) ? resp.output : [], thought = output.map(responsesReasoningText).join('');
        if (thought.length > reasoning.length && thought.startsWith(reasoning)) decoder.feed({ type: 'response.reasoning_text.delta', delta: thought.slice(reasoning.length) });
        const streamedSearch = slots.findLast(s => s.serverSide);
        for (const [output_index, item] of output.entries()) {
          if (item?.type !== 'web_search_call' || item.status !== 'completed') continue;
          const known = searchSlot(item.id, output_index);
          if (!known) decoder.feed({ type: 'response.output_item.added', output_index, item });
          if (!known?.args || known.item.status !== 'completed' || item.id && !known.id) decoder.feed({ type: 'response.output_item.done', output_index, item });
        }
        const refusal = outText ? '' : responsesRefusalText(resp);
        // Locate the first visible message even when its prefix arrived after the search.
        const { item_id, output_index } = textStart || {};
        const searchIndex = serverCallSeen ? output.findLastIndex(item => item?.type === 'web_search_call') : -1;
        let continuation;
        if (serverCallSeen && output.length && (item_id || output_index != null)) {
          const starts = output.flatMap((m, j) => m?.type === 'message' && (!item_id || m.id === item_id)
            && (output_index == null || j === output_index || textAfterServerCall && item_id && output.length === 1) ? [j] : []);
          const start = starts[0], end = textAfterServerCall && start > searchIndex ? start + 1 : undefined;
          continuation = starts.length === 1 ? responsesOutputText({ output: output.slice(start, end) }) : '';
        }
        if (serverCallSeen && !textAfterServerCall) {
          const search = output[searchIndex];
          if (search?.status === 'completed' && (!streamedSearch || output.some(item => item?.type === 'web_search_call' && item.id === streamedSearch.item.id))) {
            const answer = responsesOutputText({ output: output.slice(searchIndex + 1) });
            if (answer.trim()) {
              let target = continuation ?? answer;
              if (continuation == null && outText) {
                const whole = responsesOutputText(resp);
                if (whole !== answer && whole.startsWith(outText)) target = answer.startsWith(outText) ? '' : whole;
              }
              if (!target.startsWith(outText)) responsesFailedError = 'stream ended unexpectedly (a piece of it could not be read)';
              else {
                if (target.length > outText.length) decoder.feed({ type: 'response.output_text.delta', delta: target.slice(outText.length) });
                textAfterServerCall = true;
              }
            }
          }
        } else {
          const whole = continuation ?? responsesOutputText({ status: 'completed', ...resp });
          if (whole.length > outText.length && whole.startsWith(outText)) decoder.feed({ type: 'response.output_text.delta', delta: whole.slice(outText.length) });
        }
        if (refusal) decoder.feed({ type: 'response.refusal.delta', delta: refusal });
        const streamed = slots.some(s => !s.serverSide);   // then a call that nobody has opened may be one of them under another id
        for (const [output_index, item] of output.entries()) {
          if (item?.type === 'reasoning' || item?.type === 'function_call' && (!streamed || slotForItem(item.id, item.call_id)
              || pending.some(e => identifies(e, item, output_index)))) decoder.feed({ type: 'response.output_item.done', item, output_index });
        }
        if (evt.response && evt.response.usage) lastUsage = joinUsage(lastUsage, evt.response.usage);
        finishReason = responsesFailedError ? 'error' : refused ? 'content_filter' : 'stop';
        return true;
      }
      if (t === 'response.incomplete') { // truncated (e.g. max_output_tokens;incomplete_details.reason 为 content_filter 时单列)
        if (evt.response && evt.response.usage) lastUsage = joinUsage(lastUsage, evt.response.usage);
        finishReason = responsesIncompleteFinishReason(evt.response && evt.response.incomplete_details && evt.response.incomplete_details.reason);
        return true;
      }
      // 流内 error 事件({type:'error', code, message}):终止流并走 httpError(修前被当作未知事件忽略,半截回答被当作成功)。
      if (t === 'error') {
        responsesFailedError = providerWireStreamErrorText(evt.error && typeof evt.error === 'object' ? evt.error : evt, emitted);
        finishReason = 'error';
        return true;
      }
      if (t === 'response.failed') {
        if (evt.response && evt.response.usage) lastUsage = joinUsage(lastUsage, evt.response.usage);
        if (Array.isArray(evt.response?.output) && evt.response.output.some(responsesHasWork)) partialWork = true;
        // Terminal failure — surface the error detail to the caller's existing httpError path(文本规则见 responsesFailedText)。
        responsesFailedError = responsesFailedText(evt.response, emitted);
        finishReason = 'error';
        return true;
      }
      return false; // created / in_progress / content_part.* / output_item.done / reasoning_text.done / output_text.done / … — non-terminal
    },
    finish() {
      if (lastUsage) { markUsage(lastUsage); lastUsage = null; }
      // v1.8: serverSide toolCalls (web_search_call items) carry the raw item so the tool loop can echo it
      // back into the next request's `input` without executing anything locally.
      for (const s of slots) if (s.recovered && !s.args) s.ambiguous = true;
      const toolCalls = providerWireToolCallsFromSlots(slots.filter(s => !s.unfinished));
      // v1.7 (Responses): a `response.failed` terminal event is a protocol-level failure with no HTTP error
      // status — surface it through the caller's existing httpError path so attribution/retry behaves uniformly.
      // Completed read-only searches have their own retry policy. Hidden progress must not look like an empty failure.
      const hidden = partialWork && !toolCalls.length && !outText && !reasoning;
      const result = { text: outText, reasoning, finishReason, toolCalls, providerResponseId };
      if (hidden && (responsesFailedError || !finishReason)) result.hadOutput = true;
      if (responsesFailedError) return { ...result, httpError: responsesFailedError };
      return { ...result, ...(sealedItems.length ? { providerBlocks: { protocol: 'responses', items: sealedItems } } : {}), ...(textAfterServerCall && outText.trim() ? { serverSearchInline: true } : {}) };
    },
  };
  return decoder;
}

// 服务端 web_search_call 在工具卡上怎么显示(09 主回合与 08 子代理共用一份):query 取解析出的检索词(没有才退到占位词),
// 有来源就带上 sources;resultObj 是给界面看的「无需本地执行」结果,不进模型历史。
function providerServerSearchCard(stc) {
  let wsArgs = {}; try { wsArgs = JSON.parse((stc && stc.rawArgs) || '{}'); } catch { wsArgs = {}; }
  const display = { query: wsArgs.query || '服务端搜索' };
  if (wsArgs.actionType) display.actionType = wsArgs.actionType;
  if (wsArgs.status) display.status = wsArgs.status;
  const resultObj = { ok: true, serverSide: true, note: '服务端搜索已完成;结果由服务端自动恢复或已并入本次回答,无需本地执行' };
  if (Array.isArray(wsArgs.sources) && wsArgs.sources.length) resultObj.sources = wsArgs.sources;
  return { display, resultObj };
}

// ── 登记表 ────────────────────────────────────────────────────────────────────────────────────────────
// 写在正文 <think> 里的思考:界面上和正文分开,历史里记着它原来在正文里(reasoningInline),下一次请求照原样放回正文 —— 有的模型(MiniMax 等)
// 在工具循环里要看到自己刚才想的,拿掉会变笨;当成 reasoning_content 字段发又会被严格的服务拒收。
const reasoningContentField = call => ({ ...(call && call.reasoning ? { reasoning_content: call.reasoning, ...(call.reasoningInline ? { reasoningInline: true } : {}) } : {}),
  ...(call?.reasoningDetails ? { reasoning_details: call.reasoningDetails } : {}), ...(call?.extraContent ? { extra_content: call.extraContent } : {}) });
const replayExtras = (details, extra) => ({ ...(details?.length ? { reasoningDetails: details } : {}), ...(extra && typeof extra === 'object' ? { extraContent: extra } : {}) });
const withInlineThinking = ({ reasoningInline, reasoning_content, ...message }) => (typeof reasoning_content !== 'string' || !reasoning_content ? message
  : { ...message, content: '<think>' + reasoning_content + '</think>\n\n' + (typeof message.content === 'string' ? message.content : '') });

// A strict gateway should cost at most one compatibility attempt per route per
// cooldown. Only an explicit rejection of a field we actually sent qualifies.
const cacheHintRejections = new Map();
function cacheHintRoute(endpoint, model) {
  return require('node:crypto').createHash('sha256').update(JSON.stringify([endpoint, model])).digest('hex');
}
function cacheHintsRejected(endpoint, model) {
  if (!endpoint) return false;
  const key = cacheHintRoute(endpoint, model);
  if (cacheHintRejections.get(key) > Date.now()) return true;
  cacheHintRejections.delete(key);
  return false;
}
function rememberCacheRejection(url, model) {
  if (!url) return;
  cacheHintRejections.set(cacheHintRoute(url, model), Date.now() + 15 * 60 * 1000);
  if (cacheHintRejections.size > 128) cacheHintRejections.delete(cacheHintRejections.keys().next().value);
}
function openAiPromptHints(body, endpoint, prefix, scope, userOffset = 0) {
  if (!body.stream || !endpoint || cacheHintsRejected(endpoint, body.model)) return body;
  // Check the actual failover destination. Do not infer gateway support from a model alias.
  try { if (new globalThis.URL(endpoint).origin !== 'https://api.openai.com') return body; } catch { return body; }
  if (/^(?:gpt-4(?:o|\.1)|gpt-5(?:\.[0-5])?|o[134])(?:-|$)/i.test(body.model) && scope) {
    body.prompt_cache_key = cacheHintRoute(scope, body.model);
  }
  // Newer models route automatically. Preserve the actual user text as a
  // reusable block before per-turn data, alongside the implicit end marker.
  if (!body.input || !/^gpt-(?:5\.[6-9]|[6-9](?:\.\d+)?)(?:-|$)/i.test(body.model)) return body;
  const users = body.input.filter(item => item?.type === 'message' && item.role === 'user');
  const position = users.length - 1 - userOffset;
  const parts = users[position]?.content;
  if (!Array.isArray(parts)) return body;
  let boundary = -1;
  if (typeof prefix === 'string' && prefix.trim() && parts.length === 1 && parts[0]?.type === 'input_text'
    && parts[0].text.startsWith(prefix + '\n\n')) {
    const suffix = parts[0].text.slice(prefix.length);
    parts.splice(0, 1, { type: 'input_text', text: prefix }, { type: 'input_text', text: suffix });
    boundary = 0;
  } else if (Array.isArray(prefix) && prefix.length && prefix.length < parts.length) {
    // Keep images in place. Only annotate a verified text block, never a URL or protected reference.
    const original = toResponsesContent(prefix);
    if (original.length === prefix.length && original.every((p,i) => p.type === parts[i]?.type &&
        (p.type === 'input_text' ? p.text === parts[i].text : p.image_url === parts[i].image_url))) {
      boundary = original.findLastIndex(p => p.type === 'input_text' && p.text.trim());
    }
  }
  if (boundary < 0) return body;
  parts[boundary].prompt_cache_breakpoint = { mode: 'explicit' };
  const previous = users[position - 1]?.content?.findLast(p => p?.type === 'input_text' && p.text.trim());
  if (previous?.type === 'input_text' && previous.text.trim()) previous.prompt_cache_breakpoint = { mode: 'explicit' };
  return body;
}
// 推理模型拒收采样参数:OpenAI o 系、gpt-5.x 推理档只认缺省 temperature/top_p,用户配了温度就每个回合 400
// (「Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.」/
// 「Unsupported parameter: 'top_p' is not supported with this model.」)。认法从严:报文点名的采样参数正是这一发带了的那个,
// 且带拒收字样(「Invalid value for temperature: must be between 0 and 2」这种范围错不算);去掉两样重打一次,并把「端点 + 模型」
// 记在进程里 —— 之后 applyTemperature 直接不发(与 anthropic 从 400 学 max_tokens 上限同一个思路;Anthropic 这边新 Claude
// 由 noSampling 名单先挡住,不走这里)。
// 「点名」要求采样参数是报文的主语(samplingParamRejected):OpenAI 形回体的 "param":"temperature",或报文正文里单独出现的
// temperature / 'temperature'(不在 properties[temperature]、parameters.temperature 这种路径里),且拒收字样就在它旁边;
// 报文在说工具 / 函数的参数结构(tools[…]、function_declarations、properties、schema)时一律不认 —— 那是某个工具的参数恰好
// 叫 temperature(温控、图像、LLM 类 MCP 工具),去掉用户的温度并记住,既治不好这一发,还会让这条路由之后都丢掉温度。
const samplingRejections = new Map();
const SAMPLING_PARAMS = ['temperature', 'top_p'];
const SAMPLING_REJECTED_RE = /unsupported|not\s*support|unknown|unrecognized|not\s*(?:permitted|allowed)|extra inputs|only the default|only\s+[\d.]+\s+(?:is|are)\s+(?:allowed|supported)|不支持|不被支持|不允许|不接受|(?:仅|只)(?:支持|允许|接受|能(?:为|是|取|设为?))\s*(?:默认值?|1(?:\.0)?(?![\d.]))/i;
const SAMPLING_SCHEMA_CONTEXT_RE = /\btools?\s*[[.]|function_declarations|\bproperties\b|input_schema|\bschema\b|\$defs/i;
function samplingParamRejected(msg, key) {
  if (new RegExp(`"param"\\s*:\\s*"${key}"`, 'i').test(msg)) return SAMPLING_REJECTED_RE.test(msg);
  if (SAMPLING_SCHEMA_CONTEXT_RE.test(msg)) return false;
  const mention = new RegExp(`(?:^|[^\\w.[\\]/$-])(['"\`]?)${key}\\1(?![\\w.[\\]/-])`, 'gi');
  for (const m of msg.matchAll(mention)) {
    if (SAMPLING_REJECTED_RE.test(msg.slice(Math.max(0, m.index - 80), m.index + m[0].length + 120))) return true;
  }
  return false;
}
function samplingRoute(url, model) {
  return String(url || '') + '\n' + String(model || '');
}
function samplingRejected(url, model) {
  return Boolean(url) && samplingRejections.has(samplingRoute(url, model));
}
function retryWithoutSampling(body, error, ctx) {
  if (!body || typeof body !== 'object') return null;
  const msg = String(error || '');
  if (!SAMPLING_PARAMS.some(k => body[k] !== undefined && samplingParamRejected(msg, k))) return null;
  const { temperature, top_p, ...plain } = body;
  if (ctx && ctx.url) {
    samplingRejections.set(samplingRoute(ctx.url, body.model), true);
    if (samplingRejections.size > 256) samplingRejections.delete(samplingRejections.keys().next().value);
  }
  return plain;
}
// chat / responses 的工具归因前兼容重打:先认采样参数拒收,再认缓存提示字段拒收。
function openAiRetryBeforeToolsOn400(body, error, ctx) {
  return retryWithoutSampling(body, error, ctx) || retryWithoutOpenAiHints(body, error, ctx);
}
function retryWithoutOpenAiHints(body, error, ctx) {
  if (!body || !/unknown|unsupported|not supported|unrecognized|not permitted|not allowed|extra inputs/i.test(error)) return null;
  if (body.prompt_cache_key && /prompt_cache_key/i.test(error)) {
    const { prompt_cache_key, ...plain } = body;
    rememberCacheRejection(ctx?.url, body.model);
    return plain;
  }
  if (!Array.isArray(body.input) || !/prompt_cache_breakpoint/i.test(error)) return null;
  let changed = false;
  const input = body.input.map(item => {
    if (item?.role !== 'user' || !Array.isArray(item.content)) return item;
    return { ...item, content: item.content.map(part => {
      if (!part?.prompt_cache_breakpoint) return part;
      changed = true;
      const { prompt_cache_breakpoint, ...plain } = part;
      return plain;
    }) };
  });
  if (!changed) return null;
  rememberCacheRejection(ctx?.url, body.model);
  return { ...body, input };
}
// 可选字段被拒收(思考强度、tool_choice、stream_options):报文点名、且这一发确实带了,就只去掉它重打。修前这类 400 要么让每个回合都失败
// (菜单里的 max 不是每家都认),要么因为报文里有 tool 字样把整回合的工具全撤了。去掉的记进 ctx.dropped;重打真的通过后 07 才调
// rememberProviderRejections 按「端点 + 模型」记住,之后 providerBodyWithoutRejected 发送前就不带。连取值一起记:只拒 max 的端点,改选 high 照发。
const fieldRejections = new Map();
const providerFieldTag = (field, value) => field + '=' + (typeof value === 'string' ? value : String(value?.effort || value?.type || ''));
const wireToolName = tool => String(tool?.function?.name || tool?.name || '');
function providerBodyWithoutRejected(body, url, keys = conversationKeys(body, url), readable = false) {
  const until = body && url && fieldRejections.get(samplingRoute(url, body.model)), learned = until && new Set([...until].filter(([, at]) => at > Date.now()).map(([tag]) => tag));
  if (body) body = withoutEmptyRows(applyConversationFits(body, keys));
  if (!learned) return body;
  const plain = { ...applyLearnedHistoryFits(body, learned, readable) };
  for (const field of Object.keys(plain)) if (field !== 'system' && learned.has(providerFieldTag(field, plain[field]))) {
    if (field === 'tool_choice') dropRejectedChoice(plain, plain[field]);
    delete plain[field];
  }
  if (Array.isArray(plain.tools)) {
    const all = learned.has('tool_schema=full');
    plain.tools = plain.tools.map(tool => (all || learned.has(providerFieldTag('tool_schema', wireToolName(tool))) ? plainToolSchemas([tool], body.model)[0] : tool));
    const most = [...learned].map(tag => /^tool_count=(\d+)$/.exec(tag)).filter(Boolean).map(hit => Number(hit[1]));
    if (most.length) plain.tools = firstTools(plain.tools, Math.min(...most));
  }
  if (learned.has('system=blocks')) plain.system = systemAsText(plain.system);
  if (Array.isArray(plain.tools)) plain.tools = plain.tools.filter(tool => !learned.has(providerFieldTag('tool', wireToolName(tool))));
  if (plain.tools && !plain.tools.length) { delete plain.tools; delete plain.tool_choice; }
  return plain;
}
// 有的网关只认参数结构里最基本的几个词,见到 additionalProperties / minItems / type 数组就拒收整份请求。换成只留类型、说明、字段、必填、
// 枚举的写法再打一次,全部工具照样可用;约束没了由工具自己把关(参数不对会报错)。
const safeJsonObject = text => { try { const v = JSON.parse(text); return !!v && typeof v === 'object' && !Array.isArray(v); } catch { return false; } };
// ctx:{ root, google, left } —— left 是还能写几个字段:几种块互相引用的结构(文档类连接器常见)全展开能到几百万字,写满就停在 object。
function plainSchema(schema, ctx = { root: schema, left: 400 }, depth = 0, seen = []) {
  const google = ctx.google === true;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema) || depth > 24) return google ? { type: 'string' } : {};
  if (typeof schema.$ref === 'string') {   // 只剩一个指针的话模型看不到里面有哪些字段:换成它指的那份(自己指自己的停在 object)
    const target = seen.includes(schema.$ref) || seen.length > 6 || ctx.left <= 0 ? null : ProviderWireHooks.schemaPointerTarget?.(ctx.root, schema.$ref);
    const { $ref, ...rest } = schema;
    return target ? plainSchema({ ...target, ...rest }, ctx, depth + 1, [...seen, $ref]) : { ...(rest.description ? { description: rest.description } : {}), type: 'object' };
  }
  // 几选一:挑第一个不是 null 的;分支自己也可能是指针(「可以不填的 Item」就是 [{$ref}, {type:null}])。
  const forms = !schema.type && !schema.properties ? (Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : []) : [];
  const form = forms.find(row => row && row.type !== 'null' && (row.type || row.$ref || row.properties || row.enum));
  if (form) return plainSchema({ ...form, ...(schema.description ? { description: schema.description } : {}) }, ctx, depth + 1, seen);
  const out = {}, type = Array.isArray(schema.type) ? schema.type.find(t => t !== 'null') : schema.type;
  if (type) out.type = type;
  if (typeof schema.description === 'string') out.description = schema.description;
  if (schema.properties) {
    out.properties = {};
    for (const [name, child] of Object.entries(schema.properties)) { if (ctx.left <= 0 && depth > 0) break; ctx.left -= 1; out.properties[name] = plainSchema(child, ctx, depth + 1, seen); }
  }
  if (Array.isArray(schema.required)) { const names = schema.required.filter(name => Object.hasOwn(out.properties || {}, name)); if (names.length) out.required = names; }
  if (Array.isArray(schema.enum)) { const values = schema.enum.filter(v => v !== null); if (values.length) out.enum = values; }
  if (type === 'array') out.items = plainSchema(schema.items, ctx, depth + 1, seen);
  if (google) {   // Gemini:每一处都要有 type,枚举只许是非空字符串
    out.type ||= out.properties ? 'object' : 'string';
    if (out.enum) {
      const values = out.enum.filter(v => typeof v === 'string' && v);
      if (out.type === 'string' && values.length) out.enum = values;
      else { out.description = [out.description, 'One of: ' + JSON.stringify(out.enum).slice(0, 300)].filter(Boolean).join(' '); delete out.enum; }
    }
  }
  return out;
}
function plainToolSchemas(tools, model) {
  const google = /gemini/i.test(String(model || '')), plain = schema => plainSchema(schema, { root: schema, google, left: 400 });
  return !Array.isArray(tools) ? tools : tools.map(tool => (tool?.input_schema ? { ...tool, input_schema: plain(tool.input_schema) }
    : tool?.function?.parameters ? { ...tool, function: { ...tool.function, parameters: plain(tool.function.parameters) } }
      : tool?.parameters ? { ...tool, parameters: plain(tool.parameters) } : tool));
}
// Messages 的 system 可以是一段文字或一列文本块(缓存标记要写在块上)。只认文字的网关:拼成一段再打。
function systemAsText(system) {
  return Array.isArray(system) ? system.map(part => String(part?.text || '')).filter(Boolean).join('\n\n') : system;
}
function retryWithSystemText(body, error, dropped) {
  if (!Array.isArray(body?.system) || !/\bsystem\b[^\n]{0,80}\bstring\b/i.test(String(error || ''))) return null;
  dropped.push({ field: 'system', value: 'blocks' });
  return { ...body, system: systemAsText(body.system) };
}
// 报文在说工具的定义。点名了【某一个】(「Invalid 'tools[3].function.name'」「tools.3.custom.input_schema: …」「Invalid schema for function 'x'」):
// 先只简化它的参数结构,还不行就只去掉它,别的工具一样不动;简化管用、接着又点名下一个的,是这家的通病,才全部简化。没点名的也全部简化。
// 同一句抱怨里简化过一个没用的,下一个直接去掉。修前先把【全部】工具简化再去掉那一个,而且连简化一起记住:一个坏工具让所有工具从此少了约束。
// minimum / maximum 是普通英文词(「the maximum allowed number of output tokens」):带引号、或写成路径末尾的才算在说参数结构。
const TOOL_SCHEMA_WORDS_RE = /schema|function_?declarations\[\d+\]\.parameters|additionalProperties|(?:min|max)(?:Items|Length|Properties)\b|[."'`](?:min|max)imum\b|exclusiveM|\b(?:any|one|all)Of\b|\$(?:ref|defs)|unsupported keyword/i;
const complaintShape = said => (/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(said)?.[1] || said).replace(/\\?(["'`])(?:(?!\1).){0,200}\1/g, '#').replace(/\d+/g, '#').slice(0, 300);
function retryWithToolDefinitions(body, error, dropped) {
  const said = String(error || ''), tools = Array.isArray(body?.tools) ? body.tools : [];
  if (!tools.length) return null;
  const at = /\bfunction_?declarations\[(\d+)\]/i.exec(said) || /\btools?(?:\[(\d+)\]|["']?[.,]\s*(\d+)[.,])/i.exec(said);
  const named = /\b(?:schema|definition|parameters?|name) (?:for|of|in) (?:the )?(?:function|tool)\s*['"`]([\w.:-]+)['"`]/i.exec(said);
  const index = at ? Number(at[1] ?? at[2]) : named ? tools.findIndex(tool => wireToolName(tool) === named[1]) : -1;
  const name = wireToolName(tools[index]), shape = complaintShape(said);
  if (!name && /max_(?:output_|completion_)?tokens/i.test(said)) return null;   // 说的是输出上限,协议自己的规则会按报文降下来
  const simplified = dropped.filter(row => row.field === 'tool_schema').map(row => row.value);
  const simplify = pick => {
    const next = tools.map((tool, i) => (pick(i) ? plainToolSchemas([tool], body.model)[0] : tool));
    return JSON.stringify(next) === JSON.stringify(tools) ? null : next;
  };
  const useless = dropped.some(row => row.field === 'tool' && row.shape === shape);
  // 报的序号不一定准:抱怨的那个词(additionalProperties 等)在被点名的这件里根本没有,说的就是别的工具,全部简化。
  const word = /additionalProperties|(?:min|max)(?:Items|Length|Properties)\b|(?<=[."'`])(?:min|max)imum\b|exclusive(?:Min|Max)imum|\b(?:any|one|all)Of\b/i.exec(said)?.[0];
  const elsewhere = !!name && !!word && !JSON.stringify(tools[index]).toLowerCase().includes(word.toLowerCase()) && JSON.stringify(tools).toLowerCase().includes(word.toLowerCase());
  if (TOOL_SCHEMA_WORDS_RE.test(said) && !simplified.includes('full') && (elsewhere || !(name && (useless || simplified.includes(name))))) {
    const all = !name || elsewhere || simplified.some(before => tools.some(tool => wireToolName(tool) === before));
    const next = simplify(i => all || i === index);
    if (next) { dropped.push({ field: 'tool_schema', value: all ? 'full' : name }); return { ...body, tools: next }; }
  }
  if (!name || tools.length < 2) return null;
  dropped.push({ field: 'tool', value: name, shape });
  return { ...body, tools: tools.filter((tool, i) => i !== index) };
}
// 「一次最多收 128 件工具」:先留内置的,再按原来的顺序留外接的。记住这个数。
const isConnectorTool = tool => wireToolName(tool).includes('__');
function firstTools(tools, most) {
  if (tools.length <= most) return tools;
  const keep = new Set([...tools.filter(tool => !isConnectorTool(tool)), ...tools.filter(isConnectorTool)].slice(0, most));
  return tools.filter(tool => keep.has(tool));
}
function retryWithFewerTools(body, error, dropped) {
  const tools = Array.isArray(body?.tools) ? body.tools : [];
  // 只认说【件数】的:「'tools': array too long … maximum length 128」「too many tools … 128」「at most 128 tools」。说某一件的层数、枚举个数的不算。
  // 各家说法:「maximum number of items is 128」「List should have at most 128 items」「Tool count 200 exceeds the limit of 128」「[] is too long - 'tools'」。
  const said = String(error || ''), about = /\b(?:tools?|functions?|function declarations?)\b/i.test(said) && !/schema|depth|nesting|enum|propert|parameters|\btools?(?:\[|\.)\d/i.test(said)
    && /too (?:long|many)|number of|\bcount\b|\bsize\b|\bitems\b|\b(?:maximum|at most|up to|limit of|more than)[^\n]{0,24}\b(?:tools|functions|function declarations)\b/i.test(said);
  const hit = about && (/(?:maximum(?: (?:length|number|size))?(?: of (?:items|tools|functions))?|at most|up to|limit(?: of| is)?|more than|max(?:imum)?)[^\d\n]{0,40}(\d{1,4})/i.exec(said) || /(\d{1,4})\D{0,12}(?:maximum|limit|allowed)/i.exec(said)), most = Number(hit && hit[1]);
  if (!(most > 0) || most >= tools.length) return null;
  dropped.push({ field: 'tool_count', value: String(most) });
  return { ...body, tools: firstTools(tools, most) };
}
// 次数用完、报文说的还是工具:这一发只带内置工具,不记住(已经点名的那几件记住了,下一回合从剩下的接着来)。
function retryWithBuiltInTools(body, error, dropped, turn) {
  const tools = Array.isArray(body?.tools) ? body.tools : [], own = tools.filter(tool => !isConnectorTool(tool));
  if (!own.length || own.length === tools.length || !/\btools?\b|\bfunctions?\b|schema|工具|函数/i.test(String(error || ''))) return null;
  dropped.push({ field: 'connectors', value: String(tools.length - own.length), once: true, only: [{ key: turn, fit: 'built_in_only' }] });
  return { ...body, tools: own };
}
// 前缀已经变了的思考块不再回放:照发的话之后每一发都要先被拒一次。原文留在历史里,只打个标记(retired)。
function forgetReplayBlocks(history, keepLoop, route) {   // route:只动这条路由自己生成的;别家的等切回去时还要用
  const rows = history || [], from = keepLoop ? rows.findLastIndex(row => row?.role === 'user') : Infinity;
  for (const [i, row] of rows.entries()) {
    if (i >= from) break;
    if (route && row?.meta?.replayRoute && row.meta.replayRoute !== route) continue;
    if ((row?.providerBlocks?.blocks?.length || row?.providerBlocks?.items?.length) && !row.providerBlocks.retired) row.providerBlocks = { ...row.providerBlocks, retired: true };
    if (!keepLoop && row?.reasoning_details) row.meta = { ...row.meta, sealedRetired: true };   // 签名失效的整组都不再带(04ha fitHistoryRows)
  }
}
// 去掉的东西里要告诉用户的那几样(各一行,09 / 08 显示):思考强度、「关闭思考」、单个工具。其余(tool_choice、stream_options 等)不影响结果,不说。
function providerDroppedNotices(dropped, locale) {
  const en = locale === 'en', lines = [];
  dropped = provenDrops(dropped);
  const tools = dropped.filter(row => row.field === 'tool').map(row => row.value);
  for (const { field, value } of dropped) {
    const effort = ['reasoning_effort', 'reasoning', 'output_config'].includes(field) && (typeof value === 'string' ? value : value?.effort);
    if (effort) lines.push(en ? `[Thinking level ${effort} is not available here. The model's default was used.]` : `[思考档位 ${effort} 不可用，已用模型默认]`);
    else if (field === 'thinking' && value?.type === 'disabled') lines.push(en ? '[This provider does not accept turning thinking off for this model. The model\'s default is used instead.]' : '[服务商不接受给这个模型关闭思考,已改用模型默认值]');
    else if (field === 'thinking' && ['enabled', 'adaptive'].includes(value?.type)) lines.push(en ? '[This provider did not accept the thinking setting for this request. The model answered with its default.]' : '[服务商没有接受这次请求的思考设置,已改用模型默认值]');
    else if (field === 'pictures') lines.push(value);   // 13cc: written where it is known who read the words
    else if (field === 'tool_count') lines.push(en ? `[This provider takes at most ${value} tools at a time. Some connector tools were left out.]` : `[服务商一次最多收 ${value} 件工具,少带了几件外接工具]`);
    else if (field === 'history_text') lines.push(en ? '[This provider did not accept the earlier tool records of this conversation. They were sent as plain text; nothing is missing.]' : '[服务商不接受这条对话里之前的工具记录格式,已改成文字带过去,内容没有少]');
    else if (field === 'connectors') lines.push(en ? '[This provider keeps rejecting connector tool definitions. This turn uses the built-in tools only.]' : '[服务商一直不接受外接工具的定义,这一回合只用内置工具]');
  }
  if (tools.length === 1) lines.push(en ? `[This provider rejected the definition of the tool "${tools[0]}". It has been left out; the other tools still work.]` : `[服务商不接受工具「${tools[0]}」的定义,已去掉它,其余工具照常可用]`);
  else if (tools.length) lines.push(en ? `[This provider rejected the definitions of ${tools.length} tools (${tools.slice(0, 3).join(', ')}${tools.length > 3 ? ', …' : ''}). They have been left out; the other tools still work.]` : `[服务商不接受 ${tools.length} 件工具的定义(${tools.slice(0, 3).join('、')}${tools.length > 3 ? ' 等' : ''}),已去掉它们,其余工具照常可用]`);
  return lines;
}
// 工具参数被多包了一层(整段再编码成字符串、或放在 ```json 围栏里)而里面是一份完整的 JSON 对象:拆一次。拆不出对象就原样,由调用方照旧拒绝执行。
function providerToolArgsUnwrapped(rawArgs) {
  const said = String(rawArgs || '').trim();
  const parse = piece => { try { return JSON.parse(piece); } catch { return null; } };
  const isObject = piece => { const parsed = parse(piece); return parsed && typeof parsed === 'object' && !Array.isArray(parsed); };
  if (!said || isObject(said)) return rawArgs;
  const fence = /^```\w*\s*([\s\S]*?)\s*```$/.exec(said);
  const quoted = said.startsWith('"') ? parse(said) : null;
  const inner = fence ? fence[1] : typeof quoted === 'string' ? quoted.trim() : '';
  return isObject(inner) ? inner : rawArgs;
}
function rememberProviderRejections(url, model, dropped) {
  dropped = provenDrops(dropped);
  rememberConversationFits(dropped);
  const rows = dropped.filter(row => row.field && !row.once);
  if (!url || !rows.length) return;
  // 单件工具的拒收、报文没说原因时猜出来的改法,只记 15 分钟:连接器会更新,中转站会修好,也可能只是网关打了个嗝。字段和写法是这一家的规矩,记到重启。
  const key = samplingRoute(url, model);
  fieldRejections.set(key, new Map([...(fieldRejections.get(key) || []), ...rows.map(row => [providerFieldTag(row.field, row.value), row.field === 'tool' || row.guess ? Date.now() + 15 * 60 * 1000 : Infinity])]));
  if (fieldRejections.size > 256) fieldRejections.delete(fieldRejections.keys().next().value);
  return rows.some(row => EFFORT_TAG.test(providerFieldTag(row.field, row.value)));   // a thinking level: the page is told
}
const EFFORT_TAG = /^(?:reasoning_effort|reasoning|output_config)=./;
// The levels a service has refused, model by model: { model: ['max'] }. The menus show what is really used then.
function providerRefusedEfforts(provider) {
  const urls = [provider, ...(provider?.extraBaseUrls || []).map(raw => ProviderConnection.atBackup(provider, raw))].map(one => providerWireProtocol(one).completionUrl(one)).filter(Boolean), out = {};
  for (const [route, tags] of fieldRejections) {
    const url = urls.find(one => route.startsWith(one + '\n')); if (!url) continue;
    // Only what the service has said itself. What was found by trying is left out for a quarter of an hour and may have been something else.
    const levels = [...tags].filter(([tag, until]) => until === Infinity && EFFORT_TAG.test(tag)).map(([tag]) => tag.slice(tag.indexOf('=') + 1)), model = route.slice(url.length + 1);
    if (levels.length) out[model] = [...new Set([...(out[model] || []), ...levels])];
  }
  return out;
}
const STREAM_OPTIONS_FIELD = { field: 'stream_options', names: 'stream_options|include_usage' };
const TOOL_CHOICE_FIELD = { field: 'tool_choice', names: 'tool[_ ]choice|工具选择' };
const toolChoiceDisabled = choice => (choice?.type || choice) === 'none';
function dropRejectedChoice(plain, choice) {
  if (!toolChoiceDisabled(choice)) return;
  delete plain.tools;
  // Messages requires tool definitions for tool_use / tool_result blocks.
  if (isMessagesBody(plain)) plain.messages = historyAsText(plain, Infinity).messages;
}
const EFFORT_FIELDS = ['reasoning_effort', 'reasoning'], EFFORT_NAMES = 'reasoning(?:[_. ]?effort)?(?! models?\\b)|thinking[_ ](?:level|effort)|effort level';
const EFFORT_REFUSALS = new WeakMap();   // the row of a level that was left out → the words of the service
function retryWithoutRejectedField(fields) {
  return (body, error, ctx) => {
    // 内容审核的拒绝报文末尾常带一条 …/docs/guides/reasoning 的链接:链接不算点名字段。
    const msg = String(error || '').replace(/https?:\/\/[^\s"'<>)\]]+/g, '');
    // The same words again, although the thinking level was left out: it was not the level that was meant. It is not noted, and nobody is told that it does not exist.
    for (const row of ctx?.dropped || []) if (EFFORT_REFUSALS.has(row) && EFFORT_REFUSALS.get(row) === msg) row.innocent = true;
    if (!body || typeof body !== 'object' || !msg || /"code"\s*:\s*"(?:invalid_prompt|content_policy_violation|content_filter)"/i.test(msg)) return null;
    const drop = (field, remember) => {
      const { [field]: value, ...plain } = body;
      if (field === 'tool_choice') dropRejectedChoice(plain, value);
      const row = { field, value };
      if (remember) ctx?.dropped?.push(row);
      if (EFFORT_FIELDS.includes(field)) EFFORT_REFUSALS.set(row, msg);
      return plain;
    };
    for (const { field, names, effort } of fields) {
      if (body[field] === undefined) continue;
      // 工具参数结构的报错里恰好有同名参数时不认(同 samplingParamRejected)。
      const named = new RegExp(`"param"\\s*:\\s*"(?:${names})\\b`, 'i').test(msg)
        || !SAMPLING_SCHEMA_CONTEXT_RE.test(msg) && new RegExp(`(?:^|\\W)(?:${names})(?!\\w)`, 'i').test(msg)
        // 「Invalid value: 'max'. Supported values are: 'low', …」只引了取值、没写字段名。
        || effort && /invalid|unsupported|not\s*support|must be|should be/i.test(msg) && new RegExp(`['"\`]${effort(body)}['"\`]`, 'i').test(msg);
      if (named) return drop(field, true);
    }
    // 只说「unsupported parameter」、不说是哪个:可选字段里最常被拒的是 stream_options,去掉再试一次,但不记住(没点名,不算数)。
    if (body.stream_options && /(?:unsupported|unknown|unrecognized)\s+(?:request\s+)?(?:parameters?|fields?|arguments?)(?!\s*(?:[:='"`\w]|supplied))/i.test(msg)) return drop('stream_options', false);
    return null;
  };
}
// 400 / 422 的报文是不是真在说「这个模型 / 端点不支持工具」。修前只要出现 tool / function 字样就算:一个工具名不合法、tool_choice 不认、
// between_tools 不认,都让整回合悄悄失去全部工具。vLLM 没开工具解析时的报文先由 retryOn400 去掉 tool_choice 试一次,还是它才算。
const PROVIDER_TOOL_WORDS = '(?:tools?|functions?|(?:tool|function)[ _-]?(?:use|usage|call(?:s|ing)?)|`tools`|"tools"|\'tools\')';
const PROVIDER_TOOLS_UNSUPPORTED = [
  new RegExp(`(?:does not|doesn't|do not|don't|cannot|can't|not able to|no)\\s+(?:support|use|accept|handle)(?:\\s+(?:for|the|any|using|use of|native|parameter))*\\s+${PROVIDER_TOOL_WORDS}(?![\\w[.])`, 'i'),
  new RegExp(`(?:^|[^\\w.])${PROVIDER_TOOL_WORDS}\\s*(?:parameter\\s+)?(?:is|are|:)?\\s*(?:(?:currently|yet)\\s+)?(?:not\\s+(?:supported|available|enabled|allowed|permitted|accepted)|unsupported|disabled|unavailable|(?:extra|unknown) (?:inputs?|fields?)\\b)`, 'i'),
  new RegExp(`(?:unsupported|unknown|unrecognized|unexpected)\\s+(?:request\\s+)?(?:parameters?|fields?|arguments?|propert(?:y|ies))(?:\\s+supplied)?\\s*:?\\s*['"\`]?(?:tools|functions)\\b(?![[.])`, 'i'),
  /不支持\s*(?:使用|调用)?\s*(?:外部)?\s*(?:工具|函数|function|tools?\b)(?!\s*选择)/i, /(?:工具|函数|function[ _-]?call(?:ing)?|tools?)\s*(?:调用)?\s*(?:功能)?\s*(?:暂)?\s*(?:不支持|不可用|未启用|未开启)/i,
  /(?:tool|function)[ _-]?(?:use|call(?:s|ing)?)\b[^.\n]{0,40}\b(?:has not been enabled|unsupported)|no endpoints? found that supports? tool/i,
  /tools? param(?:eter)? requires --jinja|chat template does not (?:contain|have|include|support) (?:an? )?tools?[ -]?/i,
];
function providerToolsUnsupported(error, body) {
  const said = String(error || '');
  if (/enable-auto-tool-choice/i.test(said)) return !(body && body.tool_choice);
  return PROVIDER_TOOLS_UNSUPPORTED.some(re => re.test(said));
}
// 报文抱怨的是请求里的工具,哪怕看不懂具体哪里不对。说的是历史里某一条消息(messages.3: tool_use ids …)的不算,去掉工具也没用。
function providerToolComplaint(error) {
  const said = String(error || '');
  return !/\bmessages?(?:\.|\[)\d|role ['"`]?tool|\btool_(?:calls?|use|result)\b/i.test(said) && /\btools?\b|\bfunctions?\b|function_?declarations?|input_schema|工具|函数/i.test(said);
}
// 不支持工具的「端点 + 模型」:记 15 分钟,免得每个回合都先吃一次 400;不永久记 —— 本机服务改完启动参数重启,应当自己恢复。
const toolsUnsupportedUntil = new Map();
function rememberToolsUnsupported(url, model) {
  toolsUnsupportedUntil.set(samplingRoute(url, model), Date.now() + 15 * 60 * 1000);
  if (toolsUnsupportedUntil.size > 256) toolsUnsupportedUntil.delete(toolsUnsupportedUntil.keys().next().value);
}
function toolsKnownUnsupported(url, model) {
  return toolsUnsupportedUntil.get(samplingRoute(url, model)) > Date.now();
}
// ctx.url:这一发的补全端点。同一「端点 + 模型」从 400 学到拒收采样参数之后就不再发(见 retryWithoutSampling)。
const setTemperature = (body, temperature, ctx) => {
  if (temperature !== undefined && !samplingRejected(ctx && ctx.url, body && body.model)) body.temperature = temperature;
  return body;
};
// 调用策略给的输出上限档位(摘要 / 辅助调用)按协议自己的字段名写;anthropic 另按学到的网关上限封顶(见 04i-provider-anthropic)。
const setOutputLimit = field => (body, tokens) => {
  const n = Math.round(Number(tokens));
  if (body && typeof body === 'object' && Number.isFinite(n) && n > 0) body[field] = n;
  return body;
};
const PROVIDER_WIRE_DEFAULT = 'chat';
// Media permissions follow the actual model (including a subagent override).
// Vision, speech transcription and accepting original recordings are independent.
function providerMediaCaps(provider, model, defaults) {
  const tags = provider.models?.find(row => row?.id === model)?.caps || [];
  const enabled = kind => !tags.includes('no-' + kind + '-input') && (defaults || tags.includes(kind + '-input'));
  // Detecting a model's input type is not consent to upload arbitrary local
  // files. Only a per-model opt-in can enable originals from file_read.
  return { audio: enabled('audio'), video: enabled('video'),
    fileVideo: Array.isArray(tags) && tags.includes('video-input') && !tags.includes('no-video-input') };
}
// One turn owns these offsets. They refer to the encoded history without recordings, so a new
// tool result or steer never moves media already sent. Keep only a digest of each boundary.
function placeRecordingBatches(items, rows, placements, encode) {
  const digest = end => {
    const { createHash } = require('node:crypto');
    // Avoid constructing a second multi-MB JSON string for an image-heavy boundary.
    const json = JSON.stringify(items[end-1] ?? null, (_, value) =>
      typeof value === 'string' && value.length > 8192
        ? { sha256: createHash('sha256').update(value).digest('hex') } : value);
    return createHash('sha256').update(json).digest('hex');
  };
  let count = 0, start = 0;
  for (const group of placements) {
    const next = items[group.end];
    if (group.end > items.length || next?.role === 'tool' || next?.type === 'function_call_output' ||
        digest(group.end) !== group.digest) {
      // Rebase the invalid suffix on compaction, edits or tool-pair repair.
      placements.length = count;
      break;
    }
    start = group.until;
    count++;
  }
  if (start < rows.length) placements.push({ end: items.length, digest: digest(items.length), start, until: rows.length });
  const result = [];
  let cursor = 0;
  for (const { end, start, until } of placements) {
    while (cursor < end) result.push(items[cursor++]);
    result.push({ role: 'user', content: encode(rows.slice(start, until)) });
  }
  while (cursor < items.length) result.push(items[cursor++]);
  return result;
}
function responsesNativeMedia(provider, model) {
  const astra = /^(?:openai\/)?gpt-6\.3-astra(?:-\d{4}-\d{2}-\d{2})?$/i.test(model);
  const caps = providerMediaCaps(provider, model, astra);
  return {
    audio: caps.audio && ['wav', 'mp3', 'm4a', 'ogg', 'webm'],
    video: caps.video, fileVideo: caps.fileVideo, upload: providerUploadVideo,
    append(body, rows, placements = []) {
      const input = placeRecordingBatches(body.input, rows, placements, batch => {
        const content = [];
        for (const { note, audio, fileId, images } of batch) {
          content.push({ type: 'input_text', text: note });
          if (audio) content.push({ type: 'input_audio', audio_url: audio });
          if (fileId) content.push({ type: 'input_video_reference', execution: 'server', file_id: fileId });
          for (const url of images || []) content.push({ type: 'input_image', image_url: url });
        }
        return content;
      });
      const next = { ...body, input };
      if (rows.some(row => row.fileId) && !body.tools?.some(tool => tool.type === 'video_read')) next.tools = [...(body.tools || []), { type: 'video_read', execution: 'server' }];
      return next;
    },
  };
}
function chatNativeMedia(provider, model) {
  const caps = providerMediaCaps(provider, model, false);
  return {
    audio: caps.audio && ['mp3', 'wav'], video: caps.video, fileVideo: caps.fileVideo,
    append(body, rows, placements = []) {
      const messages = placeRecordingBatches(body.messages, rows, placements, batch => {
        const content = [];
        for (const { note, audio, format, video, images } of batch) {
          content.push({ type: 'text', text: note });
          if (audio) content.push({ type: 'input_audio', input_audio: { format, data: audio.slice(audio.indexOf(',') + 1) } });
          if (video) content.push({ type: 'video_url', video_url: { url: video } });
          for (const url of images || []) content.push({ type: 'image_url', image_url: { url } });
        }
        return content;
      });
      return { ...body, messages };
    },
  };
}
const PROVIDER_WIRE_PROTOCOLS = Object.freeze({
  chat: Object.freeze({
    nativeMedia: chatNativeMedia,
    retryBeforeToolsOn400: openAiRetryBeforeToolsOn400,
    clientRestriction: () => '',
    handoffOnSwitch: () => false,
    preferVolatileTail: () => false,
    thinkingBoundToPrefix: () => false,
    thinkingOff: () => false,
    id: 'chat', displayLabel: 'Chat Completions',
    serverWebSearch: false,
    endpointBase: service => providerShownBase(service, false),
    completionUrl: service => providerCompletionUrl(service, false),
    modelsUrl: providerWireModelsUrl,
    requestHeaders: provider => providerRequestHeaders(provider),
    encodeMessages: ({ model, messages, stream, cacheEndpoint, cacheScope }) => {
      // Signed replay blocks and message provenance belong to internal history only.
      // Switching protocols must preserve chat/tool history without sending this
      // private metadata to strict OpenAI-compatible servers.
      const wireMessages = messages.map(message => {
        if (!message || !['providerBlocks', 'meta', 'reasoningInline'].some(key => Object.prototype.hasOwnProperty.call(message, key))) return message;
        const { providerBlocks, meta, ...chatMessage } = message;
        if (providerBlocks?.protocol === 'anthropic') delete chatMessage.reasoning_content;
        return chatMessage.reasoningInline ? withInlineThinking(chatMessage) : chatMessage;
      });
      return stream
        ? openAiPromptHints({ model, messages: wireMessages, stream, stream_options: { include_usage: true } }, cacheEndpoint, null, cacheScope)
        : { model, messages: wireMessages, stream };
    },
    applyEffort: (body, effort) => { if (effort) body.reasoning_effort = effort; return body; },
    applyTemperature: setTemperature,
    applyTools: (body, tools, opts) => { body.tools = tools; body.tool_choice = opts?.final ? 'none' : 'auto'; return body; },
    outputTokensField: 'max_tokens',
    applyOutputLimit: setOutputLimit('max_tokens'),
    // flash 系模型缺省思考,400 token 的预算会被隐藏推理吃光、正文为空(52 号文 §3 实测),所以显式关思考;端点不认这两个字段回 400 时
    // 调用方以 plain:true 去掉重打一次。temperature:0 求稳;这个端点 + 模型已从 400 学到拒收采样参数(推理模型)就不带(见 retryWithoutSampling)。
    encodeQuick: ({ model, messages, plain, provider }) => ({ model, messages, stream: false,
      ...(samplingRejected(providerCompletionUrl(provider, false), model) ? {} : { temperature: 0 }),
      max_tokens: 400, ...(plain ? {} : { thinking: { type: 'disabled' }, enable_thinking: false }) }),
    decodeCompletion: decodeChatCompletion,
    createStreamDecoder: createChatStreamDecoder,
    normalizeUsage: usage => usage,
    assistantHistoryFields: reasoningContentField,
    retryOn400: retryWithoutRejectedField([{ field: 'reasoning_effort', names: EFFORT_NAMES, effort: body => body.reasoning_effort }, TOOL_CHOICE_FIELD, STREAM_OPTIONS_FIELD]),
  }),
  responses: Object.freeze({
    nativeMedia: responsesNativeMedia,
    retryBeforeToolsOn400: openAiRetryBeforeToolsOn400,
    clientRestriction: () => '',
    handoffOnSwitch: () => false,
    preferVolatileTail: () => false,
    thinkingBoundToPrefix: () => false,
    thinkingOff: () => false,
    id: 'responses', displayLabel: 'Responses API',
    serverWebSearch: true,
    // 对抗轮(open-risk):responses 走原样 baseUrl + /responses(不加 /v1,与官方 SDK 示例一致),见 04h providerResponsesBase。
    endpointBase: service => providerShownBase(service, true),
    completionUrl: service => providerCompletionUrl(service, true),
    modelsUrl: providerWireModelsUrl,
    requestHeaders: provider => providerRequestHeaders(provider),
    encodeMessages: ({ model, messages, stream, instructions, serverItems, foldSystem, cacheEndpoint, cacheUserPrefix, cacheScope, cacheUserOffset }) => openAiPromptHints({
      model,
      instructions: typeof instructions === 'string' ? instructions : responsesInstructions(messages, foldSystem === true),
      // v1.8: server-side tool items (web_search_call) are appended to `input` AFTER the translated history —
      // DeepSeek restores the search results server-side and the model continues on the next call.
      input: [...buildResponsesInputItems(messages), ...(Array.isArray(serverItems) ? serverItems : [])],
      stream,
    }, cacheEndpoint, cacheUserPrefix, cacheScope, cacheUserOffset),
    applyEffort: (body, effort) => { if (effort) body.reasoning = { effort }; return body; },
    applyTemperature: setTemperature,
    // v1.8.2: server-side web_search mapping only when the provider opts in (serverWebSearch:true) —
    // otherwise web_search stays a LOCAL function tool (builtin backend fallback, works on any provider).
    applyTools: (body, tools, opts) => { body.tools = toResponsesTools(tools, opts && opts.serverWebSearch === true); body.tool_choice = opts?.final ? 'none' : 'auto'; return body; },
    outputTokensField: 'max_output_tokens',
    applyOutputLimit: setOutputLimit('max_output_tokens'),
    encodeQuick: ({ model, messages, plain }) => {
      const list = Array.isArray(messages) ? messages : [];
      const system = list.filter(m => m && m.role === 'system').map(m => m.content).join('\n\n');
      const user = list.filter(m => m && m.role === 'user').map(m => m.content).join('\n');
      return { model, instructions: system, input: user, stream: false, max_output_tokens: 400, ...(plain ? {} : { reasoning: { effort: 'minimal' } }) };
    },
    decodeCompletion: decodeResponsesCompletion,
    createStreamDecoder: createResponsesStreamDecoder,
    normalizeUsage: usage => usage,
    assistantHistoryFields: call => ({ ...reasoningContentField(call), ...(call?.providerBlocks ? { providerBlocks: call.providerBlocks } : {}) }),
    retryOn400: retryWithoutRejectedField([{ field: 'reasoning', names: EFFORT_NAMES, effort: body => body.reasoning?.effort }, TOOL_CHOICE_FIELD]),
  }),
  // 批 2:Anthropic Messages(官方与兼容网关)。编解码见 04i-provider-anthropic.js;这里只接线:配对自愈、makeId / redact 钩子。
  anthropic: Object.freeze({
    nativeMedia: () => null,
    thinkingBoundToPrefix: model => anthropicModelTraits(model).adaptive,   // 新一代的思考块和它前面的内容绑在一起;旧一代只验签名
    thinkingOff: provider => normalizeAnthropicThinking(provider?.anthropicThinking) === 'off',
    retryBeforeToolsOn400: (body, error, ctx) => {
      const plain = anthropicCacheRetryBodyOn400(body, error);
      if (plain) rememberCacheRejection(ctx?.url, body.model);
      return plain;
    },
    id: 'anthropic', displayLabel: 'Anthropic Messages',
    clientRestriction: anthropicClientRestriction,
    preferVolatileTail: model => anthropicModelTraits(model).claude,
    serverWebSearch: false, // 批 3 映射 web_search_20260209
    endpointBase: anthropicShownBase,
    completionUrl: anthropicMessagesUrl,
    modelsUrl: anthropicModelsUrl,
    requestHeaders: anthropicRequestHeaders,
    handoffOnSwitch: anthropicHandoffOnSwitch,
    encodeMessages: ({ model, messages, stream, instructions, provider, hasTools, cacheUserPrefix, cachePrompt, cacheEndpoint, historyRoute }) => encodeAnthropicMessages({
      historyRoute,
      model, stream, instructions, provider, hasTools, cacheUserPrefix, cachePrompt, omitCacheMarkers: cacheHintsRejected(cacheEndpoint, model),
      // 与 Responses 同一个配对自愈:tool_use 必须紧跟 tool_result,缺了补合成结果(只改副本)。
      messages: responsesHistoryWithCompleteToolPairs(messages).history,
    }),
    applyEffort: applyAnthropicEffort,
    applyTemperature: applyAnthropicTemperature,
    applyTools: (body, tools, opts) => { if (opts?.final) body.tool_choice = { type: 'none' }; return applyAnthropicTools(body, tools); },
    outputTokensField: 'max_tokens',
    applyOutputLimit: applyAnthropicOutputLimit,
    encodeQuick: encodeAnthropicQuick,
    decodeCompletion: (payload, opts) => decodeAnthropicCompletion(payload, { requestModel: opts && opts.requestModel, newId: ProviderWireHooks.makeId, scrub: ProviderWireHooks.redact }),
    createStreamDecoder: opts => createAnthropicStreamDecoder({ ...opts, newId: ProviderWireHooks.makeId, scrub: ProviderWireHooks.redact }),
    normalizeUsage: normalizeAnthropicUsage,
    // thinking 的文字照旧进 reasoning_content(界面、摘要都认它);带签名的内容块原样进 providerBlocks,供同一段工具循环里回放。
    assistantHistoryFields: call => ({ ...reasoningContentField(call), ...(call && call.providerBlocks ? { providerBlocks: call.providerBlocks } : {}) }),
    retryOn400: (...args) => retryWithoutRejectedField([TOOL_CHOICE_FIELD])(...args) || anthropicRetryBodyOn400(...args),
  }),
});
// 唯一的协议值归一:登记过的键原样,其余(缺失、空串、大小写不对、原型链名字、非字符串)一律当缺省 chat ——
// 与修前各处的 `x === 'responses' ? 'responses' : 'chat'` 输出逐项相同,只是口径现在由登记表给。
function normalizeProviderApiStyle(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_WIRE_PROTOCOLS, value) ? value : PROVIDER_WIRE_DEFAULT;
}
// 按服务商(对象,读 .apiStyle)或协议值(字符串)取表项。
function providerWireProtocol(providerOrStyle) {
  const style = providerOrStyle && typeof providerOrStyle === 'object' ? providerOrStyle.apiStyle : providerOrStyle;
  return PROVIDER_WIRE_PROTOCOLS[normalizeProviderApiStyle(style)];
}
// 调用方没说协议时按请求体形状认(Responses 用 input 项,chat 用 messages)—— 只给没传 protocol 的老调用点兜底。
// anthropic 的请求体也用 messages,认不出来;所有调用点都显式传 protocol,这里只是老接口的兜底。
function providerWireProtocolForBody(body) {
  return PROVIDER_WIRE_PROTOCOLS[body && Array.isArray(body.input) ? 'responses' : 'chat'];
}
