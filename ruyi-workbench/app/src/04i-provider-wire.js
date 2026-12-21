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
// 依赖纪律:本模块只引用 04h(零出边)。要用的 makeId(00)、redact(04-permission-runtime)、配对与参数自愈(02)
// 都在唯一大 SCC 里,直接引用会把本模块拽进环(module-dependency-graph.static 的 SCC 规模上限 32,已满)。这四样走
// ProviderWireHooks 延迟绑定,由 07-autonomy 在顶层一次填好(先例 06j SchedulerHooks、01f cliHost);单文件加载即执行,
// 早于任何一次调用。局部量一律【不叫 text】(outText / said / out):扫描器按顶层符号名认引用,00-boot 有个 text() 响应助手,
// 裸标识符 text 会凭空造出一条 04i -> 00-boot 的边、把本模块拖进 SCC(与 06i 同一个坑);对象键 text: 不算引用。
//
// 表项成员(每项冻结;函数成员一律是函数,不用 null 表示「没有这一步」):
//   id                         协议值(= provider.apiStyle,经 normalizeProviderApiStyle 归一)
//   serverWebSearch            能否把本地 web_search 映射成服务端工具(provider.serverWebSearch 只对它为 true 的协议生效)
//   endpointBase(baseUrl)      显示 / failover 粘住键用的 base
//   completionUrl(baseUrl)     补全端点;base 没配 → ''(调用方据此报「provider base URL is not set」)
//   modelsUrl(baseUrl)         模型清单端点;base 没配 → ''
//   requestHeaders(provider, { model })            出站请求头(anthropic 按模型带 beta 头;另两种协议不看 model)
//   encodeMessages({ model, messages, stream, instructions, serverItems, foldSystem })
//                              基础请求体。messages 是 chat 形历史,首条是 system;instructions 缺省取首条 system 的正文,
//                              foldSystem 再把历史里后插的 system/developer 规则折进去(Responses 没有多 system 通道);
//                              serverItems 是上一发回来的服务端工具项(Responses 的 web_search_call),原样接在历史之后
//   applyEffort(body, effort)  推理强度字段(effort 为空不写)
//   applyTemperature(body, t, { url })  采样温度(t 为 undefined 不写;anthropic 对拒收采样参数的新 Claude 模型不写;
//                              chat / responses 在这个端点 + 模型从 400 学到「不收采样参数」之后不写,见 retryWithoutSampling)
//   applyTools(body, tools, { serverWebSearch })   工具 + tool_choice:'auto'(工具是 chat 形,协议自己翻译)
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
//   normalizeUsage(usage)      用量归一到 OpenAI 口径(prompt_tokens 含缓存);chat / responses 原样
//   assistantHistoryFields(call)                   本次回复随 assistant 消息落进历史的协议字段
//   retryOn400(body, errText, { url })  400 的协议内兼容重打:返回去掉冲突字段的新请求体,或 null(不重打;chat / responses 恒 null)
//   retryBeforeToolsOn400(body, errText, { url }) 明确的协议字段拒收，在工具归因前处理；确凿超窗与禁止重放仍优先。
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
function applyProviderReasoningEffort(body, provider, apiStyle) {
  const effort = providerReasoningEffort(provider);
  if (!effort || !body || typeof body !== 'object') return body;
  providerWireProtocol(apiStyle).applyEffort(body, effort);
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
  // (绝不静默丢图)。图片是否随消息发由上游闸住:provider.vision !== true 时根本不建 image part(09-workflow)。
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
      if (reasoning) items.push({ type: 'reasoning', content: [{ type: 'reasoning_text', text: reasoning }] });
      const said = typeof m.content === 'string' ? m.content : '';
      if (said) items.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: said }] });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          if (!tc || tc.id == null) continue;
          items.push({ type: 'function_call', call_id: String(tc.id), name: (tc.function && tc.function.name) || '', arguments: (tc.function && tc.function.arguments) || '' });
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
function providerWireModelsUrl(baseUrl) {
  const base = providerBaseWithV1(baseUrl);
  return base ? base + '/models' : '';
}
// 服务商侧响应 id(21-E0 辅助关联;请求侧 modelCallId 为主键,无 id 的端点保持空串)。
function providerWireResponseIdOf(evt) {
  if (evt && evt.response && typeof evt.response.id === 'string' && evt.response.id) return evt.response.id;
  if (evt && typeof evt.id === 'string' && evt.id && evt.type !== 'response.created') return evt.id;
  return '';
}
// 流式工具调用槽 → 返回值里的 toolCalls:空名滤掉、缺 id 现补;服务端工具(web_search_call)带原始 item 以便原样回传。
function providerWireToolCallsFromSlots(slots) {
  return slots.filter(t => t.name).map(t => {
    const base = { id: t.id || ProviderWireHooks.makeId('call'), name: t.name, rawArgs: t.args || '{}' };
    if (t.serverSide) { base.serverSide = true; if (t.item) base.item = t.item; }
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
function decodeChatCompletion(j) {
  const ch = j && j.choices && j.choices[0];
  const msg = ch && ch.message;
  // E6:推理链两种拼法都认(reasoning_content / reasoning)。
  const reasoning = (msg && typeof msg.reasoning_content === 'string' && msg.reasoning_content) || (msg && typeof msg.reasoning === 'string' && msg.reasoning) || '';
  const toolCalls = Array.isArray(msg && msg.tool_calls)
    ? msg.tool_calls.map(tc => ({ id: tc.id || ProviderWireHooks.makeId('call'), name: tc.function && tc.function.name, rawArgs: (tc.function && tc.function.arguments) || '{}' })).filter(t => t.name)
    : [];
  const outText = chatCompletionText(msg);   // 局部量不叫 text(见头注:裸 text 会凭空造出 04i → 00-boot 的边)
  // 200 回体里装着错误:顶层 {error}(网关额度用尽 / 上游出错常这样回,没有 choices)、choices[0].error、finish_reason:'error'(OpenRouter 等)。
  // 与流式解码器同一口径:没有任何正文 / 工具调用时,或 finish_reason 明说 error 时才算失败(有 choices 且有内容的回体里夹一个 error 字段不算)。
  const finishErr = String(ch && ch.finish_reason || '').toLowerCase() === 'error';
  const errObj = (j && j.error) || (ch && ch.error) || (finishErr ? { type: 'error', message: 'finish_reason=error' } : null);
  const failureText = errObj && ((!outText.trim() && !toolCalls.length) || finishErr) ? providerWireStreamErrorText(errObj, false, 'Provider error') : '';
  return providerWireDecoded(j, { text: outText, reasoning, toolCalls, finishReason: failureText ? 'error' : (ch && ch.finish_reason), incomplete: providerWireIncomplete(j, false), failureText });
}
// chat 流式:choices[0].delta 的 content / reasoning_content(或 reasoning)/ tool_calls 分片;终止靠分帧层的 [DONE]。
function createChatStreamDecoder({ onEvent, markUsage, onProgress }) {
  let outText = '', reasoning = '', finishReason = null, providerResponseId = '', streamError = '', emitted = false;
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
  const selectSlot = tc => {
    // Priority 1: an explicit, non-empty id is the authoritative call identity -> find-or-create by id
    // (idempotent whether the provider sends the id once at the start or repeats it on every fragment).
    if (typeof tc.id === 'string' && tc.id) {
      let s = slots.find(x => x.id === tc.id);
      if (!s) {
        // Adopt a slot previously opened for this same index that has not yet been assigned an id.
        if (tc.index != null) s = slots.find(x => !x.id && x.index === tc.index);
        if (s) s.id = tc.id;
        else { s = { id: tc.id, index: (tc.index != null ? tc.index : null), name: '', args: '' }; slots.push(s); }
      }
      curSlot = s; return s;
    }
    // Priority 2: no id but an explicit index -> find-or-create by index (the standard OpenAI shape where
    // continuation fragments carry only the index). 同一个 index 可能先后开过几个槽(Gemini 兼容端点给每个并行调用
    // 都发 index:0、各带不同 id):只带 index 的续片属于【最近开的】那个槽,不是第一个。
    if (tc.index != null) {
      let s = slots.findLast(x => x.index === tc.index);
      if (!s) { s = { id: '', index: tc.index, name: '', args: '' }; slots.push(s); }
      curSlot = s; return s;
    }
    // Priority 3: neither id nor index -> keep writing to the current slot (open a first default slot if this
    // is the very first fragment).
    if (!curSlot) { curSlot = { id: '', index: null, name: '', args: '' }; slots.push(curSlot); }
    return curSlot;
  };
  return {
    feed(evt) {
      if (!providerResponseId) providerResponseId = providerWireResponseIdOf(evt);
      if (evt.usage) lastUsage = evt.usage;
      // 流内错误帧(上游中途失败时网关/代理常这样收尾,有的还跟一个 [DONE]):终止流,交给调用方的 httpError 路径。
      // 修前它被当成普通帧忽略,半截回答被当作成功落盘。
      if (evt.error && !evt.choices?.length) { streamError = providerWireStreamErrorText(evt.error, emitted); return true; }
      const ch = evt.choices && evt.choices[0];
      if (!ch) return false;
      if (ch.finish_reason) finishReason = ch.finish_reason;
      const delta = ch.delta;
      if (delta) {
        const reason = (typeof delta.reasoning_content === 'string' && delta.reasoning_content) || (typeof delta.reasoning === 'string' && delta.reasoning) || '';
        if (reason) { reasoning += reason; onEvent({ type: 'thinking_delta', text: reason }); }
        if (typeof delta.content === 'string' && delta.content) { outText += delta.content; emitted = true; onEvent({ type: 'assistant_delta', text: delta.content }); }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            if (tc.id || tc.function?.name || tc.function?.arguments) onProgress?.();
            const slot = selectSlot(tc);
            emitted = true;
            // 有的端点每一片都重复完整的 function.name:与已拼出的名字相同就不再追加(否则成了 file_readfile_read);
            // 真正分片的名字('file_' + 'read')每片不同,照旧拼接。
            if (tc.function) { if (tc.function.name && tc.function.name !== slot.name) slot.name += tc.function.name; if (typeof tc.function.arguments === 'string') slot.args += tc.function.arguments; }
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
      const out = { text: outText, reasoning, finishReason: streamError ? 'error' : finishReason, toolCalls: providerWireToolCallsFromSlots(slots), providerResponseId };
      if (streamError) out.httpError = streamError;
      return out;
    },
  };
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
function responsesFailedText(resp) {
  const err = resp && (resp.error || resp.last_error);
  // 错误文案可能只有“缩短请求”，保留超窗码供重试分类。
  const em = providerWireContextExceeded(err?.code) ? [err.code, err.message].filter(Boolean).join(' ')
    : (err && (err.message || err.code)) || (err && typeof err === 'object' ? JSON.stringify(err) : String(err || ''));
  const said = 'Responses failed' + (em ? ': ' + ProviderWireHooks.redact(String(em).slice(0, 400)) : ' (no error detail)');
  return /context|length|token/i.test(said) ? 'HTTP 400: ' + said : said;
}
function decodeResponsesCompletion(j) {
  const out = Array.isArray(j && j.output) ? j.output : [];
  let reasoning = '';
  const toolCalls = [];
  for (const item of out) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'function_call') {
      toolCalls.push({ id: item.call_id || ProviderWireHooks.makeId('call'), name: item.name, rawArgs: (typeof item.arguments === 'string' && item.arguments) ? item.arguments : '{}' });
      continue;
    }
    if (item.type === 'reasoning') {
      for (const part of (Array.isArray(item.content) ? item.content : [])) { if (part && part.type === 'reasoning_text' && typeof part.text === 'string') reasoning += part.text; }
    }
  }
  const status = j && j.status;
  const failureText = String(status || '').toLowerCase() === 'failed' ? responsesFailedText(j)
    : j?.error && !out.length ? providerWireStreamErrorText(j.error, false, 'Provider error') : '';
  return providerWireDecoded(j, {
    text: responsesOutputText(j), reasoning, toolCalls: toolCalls.filter(t => t.name),
    finishReason: status === 'incomplete' ? responsesIncompleteFinishReason(j.incomplete_details && j.incomplete_details.reason) : (status === 'failed' ? 'error' : 'stop'),
    incomplete: providerWireIncomplete(j, String(status || '').toLowerCase() === 'incomplete'),
    failureText,
  });
}
// ── OpenAI Responses API stream (DeepSeek /v1/responses) ────────────────────────────────────────
// Events: response.created | response.in_progress | response.output_item.added/done |
// response.content_part.added/done | response.reasoning_text.delta/done | response.output_text.delta/done |
// response.function_call_arguments.delta/done | response.completed | response.incomplete | response.failed.
// No `data: [DONE]` — the stream ends on response.completed/incomplete/failed.
function createResponsesStreamDecoder({ onEvent, markUsage, onProgress }) {
  let outText = '', reasoning = '', finishReason = null, providerResponseId = '', responsesFailedError = '', emitted = false;
  // 「服务端搜索已在本次回复内跑完并接着作答」的判据:web_search_call 项出现之后又到了正文(DashScope / OpenAI 的 hosted web_search
  // 就是这个形状:搜索与作答在同一个 response 里,结果只在模型这一发里用掉,不会再恢复给下一发)。DeepSeek 的形状是搜索项之后
  // 回复就结束、正文要等回传搜索项的下一发才来 —— 不满足这个判据,仍走回传。判据由调用方(09 / 08 的工具循环)消费:成立时
  // 这一发的正文就是最终回答,不再把搜索项回传、也不再为它多请求一轮。
  let serverCallSeen = false, textAfterServerCall = false;
  // 用量只记最后一份、finish() 报一次(同 chat:中途事件自带的 usage 与终止事件的 usage 是同一次调用的累计值,
  // 逐个 markUsage 会重复计费);incomplete / failed 的回体也带 usage,照样要记(截断的那一发同样花了钱)。
  let lastUsage = null;
  const slots = [];
  let curSlot = null;
  // function_call 的参数有的端点只在 .done 事件里给全量(不发 delta):按 item_id / call_id 找槽,槽里还没有参数才补。
  const slotForItem = (itemId, callId) => (itemId && slots.find(x => x.itemId === itemId)) || (callId && slots.find(x => x.id === callId)) || null;
  return {
    feed(evt) {
      if (!providerResponseId) providerResponseId = providerWireResponseIdOf(evt);
      if (evt && evt.usage) lastUsage = evt.usage; // some events carry usage directly
      const t = evt && evt.type;
      if ((t === 'response.output_item.added' || t === 'response.output_item.done') && evt.item
          || (t === 'response.function_call_arguments.delta' || t === 'response.reasoning_summary_text.delta') && evt.delta
          || t === 'response.web_search_call.searching') onProgress?.();
      if (t === 'response.output_item.added' && evt.item && evt.item.type === 'function_call') {
        // A function_call output item opens/selects its slot (call_id + name), arguments stream separately.
        // 对抗轮(P1-2):以 call_id 为主键选槽 —— 并行 function_call 是常态(官方文档 parallel_tool_calls 忽略
        // = 始终开启),delta 事件自带 item_id,必须按 item_id 路由参数,不能依赖"最后 added 的槽"(交错事件序会错配)。
        const fc = evt.item;
        const id = fc.call_id || ProviderWireHooks.makeId('call');
        let s = slots.find(x => x.id === id);
        if (!s) { s = { id, index: null, name: fc.name || '', args: '', itemId: evt.item && evt.item.id || '' }; slots.push(s); }
        else if (fc.name) s.name += fc.name;
        curSlot = s;
        return false;
      }
      // v1.8: a web_search_call output item is a SERVER-SIDE tool invocation (DeepSeek /responses executes
      // the search itself). Surface it as a toolCall named 'web_search' with serverSide:true so the tool
      // loop knows NOT to execute it locally; the raw item is carried back to the next request's `input`
      // (DeepSeek restores the search results server-side). status/output arrive on the .done event.
      if (t === 'response.output_item.added' && evt.item && evt.item.type === 'web_search_call') {
        const ws = evt.item;
        const id = ws.id || ProviderWireHooks.makeId('call');
        let s = slots.find(x => x.id === id);
        if (!s) { s = { id, index: null, name: 'web_search', args: '', itemId: id, serverSide: true, item: ws }; slots.push(s); }
        curSlot = s;
        serverCallSeen = true;
        return false;
      }
      if (t === 'response.output_item.done' && evt.item && evt.item.type === 'web_search_call') {
        const ws = evt.item;
        const id = ws.id || '';
        let s = id ? slots.find(x => x.id === id) : curSlot;
        if (s) {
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
        // 对抗轮(P1-2):优先按事件的 item_id 精确定位槽(并行时 arguments delta 按 item_id 路由,绝不串写);
        // item_id 缺失/未命中才回退到"最近 added 的槽"(串行单调用场景,与旧行为一致)。
        let target = null;
        const itemId = evt && evt.item_id;
        if (typeof itemId === 'string' && itemId) target = slots.find(x => x.itemId === itemId);
        if (!target) target = curSlot;
        if (!target) { target = { id: ProviderWireHooks.makeId('call'), index: null, name: '', args: '', itemId: '' }; slots.push(target); }
        target.args += evt.delta;
        emitted = true;
        curSlot = target;
        return false;
      }
      if (t === 'response.function_call_arguments.done' && typeof evt.arguments === 'string') {
        const target = slotForItem(evt.item_id, '') || curSlot;
        if (target && !target.args && !target.serverSide) { target.args = evt.arguments; emitted = true; }
        return false;
      }
      if (t === 'response.output_item.done' && evt.item && evt.item.type === 'function_call') {
        const fc = evt.item;
        let s = slotForItem(fc.id, fc.call_id);
        // 只发 .done 不发 .added 的端点:在这里开槽(与 added 同形)。
        if (!s) { s = { id: fc.call_id || ProviderWireHooks.makeId('call'), index: null, name: '', args: '', itemId: fc.id || '' }; slots.push(s); }
        if (!s.name && fc.name) s.name = fc.name;
        if (!s.args && typeof fc.arguments === 'string' && fc.arguments) { s.args = fc.arguments; emitted = true; }
        return false;
      }
      if (t === 'response.reasoning_text.delta' && typeof evt.delta === 'string' && evt.delta) {
        reasoning += evt.delta; onEvent({ type: 'thinking_delta', text: evt.delta }); return false;
      }
      if (t === 'response.output_text.delta' && typeof evt.delta === 'string' && evt.delta) {
        outText += evt.delta; emitted = true; onEvent({ type: 'assistant_delta', text: evt.delta });
        if (serverCallSeen) textAfterServerCall = true;
        return false;
      }
      if (t === 'response.completed') {
        // Final event: the full response object (with usage) rides on the event.
        if (evt.response && evt.response.usage) lastUsage = evt.response.usage;
        finishReason = 'stop';
        return true;
      }
      if (t === 'response.incomplete') { // truncated (e.g. max_output_tokens;incomplete_details.reason 为 content_filter 时单列)
        if (evt.response && evt.response.usage) lastUsage = evt.response.usage;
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
        if (evt.response && evt.response.usage) lastUsage = evt.response.usage;
        // Terminal failure — surface the error detail to the caller's existing httpError path(文本规则见 responsesFailedText)。
        responsesFailedError = responsesFailedText(evt.response);
        finishReason = 'error';
        return true;
      }
      return false; // created / in_progress / content_part.* / output_item.done / reasoning_text.done / output_text.done / … — non-terminal
    },
    finish() {
      if (lastUsage) { markUsage(lastUsage); lastUsage = null; }
      // v1.8: serverSide toolCalls (web_search_call items) carry the raw item so the tool loop can echo it
      // back into the next request's `input` without executing anything locally.
      const toolCalls = providerWireToolCallsFromSlots(slots);
      // v1.7 (Responses): a `response.failed` terminal event is a protocol-level failure with no HTTP error
      // status — surface it through the caller's existing httpError path so attribution/retry behaves uniformly.
      if (responsesFailedError) return { text: outText, reasoning, finishReason, toolCalls, httpError: responsesFailedError, providerResponseId };
      return { text: outText, reasoning, finishReason, toolCalls, providerResponseId, ...(textAfterServerCall && outText.trim() ? { serverSearchInline: true } : {}) };
    },
  };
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
const reasoningContentField = call => (call && call.reasoning ? { reasoning_content: call.reasoning } : {});
const noRetryOn400 = () => null;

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
    preferVolatileTail: () => false,
    id: 'chat', displayLabel: 'Chat Completions',
    serverWebSearch: false,
    endpointBase: baseUrl => providerApiBase(baseUrl, false),
    completionUrl: baseUrl => providerCompletionUrl(baseUrl, false),
    modelsUrl: providerWireModelsUrl,
    requestHeaders: provider => providerRequestHeaders(provider),
    encodeMessages: ({ model, messages, stream, cacheEndpoint, cacheScope }) => {
      // Signed replay blocks and message provenance belong to internal history only.
      // Switching protocols must preserve chat/tool history without sending this
      // private metadata to strict OpenAI-compatible servers.
      const wireMessages = messages.map(message => {
        if (!message || (!Object.prototype.hasOwnProperty.call(message, 'providerBlocks') && !Object.prototype.hasOwnProperty.call(message, 'meta'))) return message;
        const { providerBlocks, meta, ...chatMessage } = message;
        if (providerBlocks?.protocol === 'anthropic') delete chatMessage.reasoning_content;
        return chatMessage;
      });
      return stream
        ? openAiPromptHints({ model, messages: wireMessages, stream, stream_options: { include_usage: true } }, cacheEndpoint, null, cacheScope)
        : { model, messages: wireMessages, stream };
    },
    applyEffort: (body, effort) => { if (effort) body.reasoning_effort = effort; return body; },
    applyTemperature: setTemperature,
    applyTools: (body, tools) => { body.tools = tools; body.tool_choice = 'auto'; return body; },
    outputTokensField: 'max_tokens',
    applyOutputLimit: setOutputLimit('max_tokens'),
    // flash 系模型缺省思考,400 token 的预算会被隐藏推理吃光、正文为空(52 号文 §3 实测),所以显式关思考;端点不认这两个字段回 400 时
    // 调用方以 plain:true 去掉重打一次。temperature:0 求稳;这个端点 + 模型已从 400 学到拒收采样参数(推理模型)就不带(见 retryWithoutSampling)。
    encodeQuick: ({ model, messages, plain, provider }) => ({ model, messages, stream: false,
      ...(samplingRejected(providerCompletionUrl(provider && provider.baseUrl, false), model) ? {} : { temperature: 0 }),
      max_tokens: 400, ...(plain ? {} : { thinking: { type: 'disabled' }, enable_thinking: false }) }),
    decodeCompletion: decodeChatCompletion,
    createStreamDecoder: createChatStreamDecoder,
    normalizeUsage: usage => usage,
    assistantHistoryFields: reasoningContentField,
    retryOn400: noRetryOn400,
  }),
  responses: Object.freeze({
    nativeMedia: responsesNativeMedia,
    retryBeforeToolsOn400: openAiRetryBeforeToolsOn400,
    preferVolatileTail: () => false,
    id: 'responses', displayLabel: 'Responses API',
    serverWebSearch: true,
    // 对抗轮(open-risk):responses 走原样 baseUrl + /responses(不加 /v1,与官方 SDK 示例一致),见 04h providerResponsesBase。
    endpointBase: baseUrl => providerApiBase(baseUrl, true),
    completionUrl: baseUrl => providerCompletionUrl(baseUrl, true),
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
    applyTools: (body, tools, opts) => { body.tools = toResponsesTools(tools, opts && opts.serverWebSearch === true); body.tool_choice = 'auto'; return body; },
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
    assistantHistoryFields: reasoningContentField,
    retryOn400: noRetryOn400,
  }),
  // 批 2:Anthropic Messages(官方与兼容网关)。编解码见 04i-provider-anthropic.js;这里只接线:配对自愈、makeId / redact 钩子。
  anthropic: Object.freeze({
    nativeMedia: () => null,
    retryBeforeToolsOn400: (body, error, ctx) => {
      const plain = anthropicCacheRetryBodyOn400(body, error);
      if (plain) rememberCacheRejection(ctx?.url, body.model);
      return plain;
    },
    id: 'anthropic', displayLabel: 'Anthropic Messages',
    preferVolatileTail: model => anthropicModelTraits(model).claude,
    serverWebSearch: false, // 批 3 映射 web_search_20260209
    endpointBase: anthropicApiBase,
    completionUrl: anthropicMessagesUrl,
    modelsUrl: anthropicModelsUrl,
    requestHeaders: anthropicRequestHeaders,
    encodeMessages: ({ model, messages, stream, instructions, provider, hasTools, cacheUserPrefix, cachePrompt, cacheEndpoint }) => encodeAnthropicMessages({
      model, stream, instructions, provider, hasTools, cacheUserPrefix, cachePrompt, omitCacheMarkers: cacheHintsRejected(cacheEndpoint, model),
      // 与 Responses 同一个配对自愈:tool_use 必须紧跟 tool_result,缺了补合成结果(只改副本)。
      messages: responsesHistoryWithCompleteToolPairs(messages).history,
    }),
    applyEffort: applyAnthropicEffort,
    applyTemperature: applyAnthropicTemperature,
    applyTools: applyAnthropicTools,
    outputTokensField: 'max_tokens',
    applyOutputLimit: applyAnthropicOutputLimit,
    encodeQuick: encodeAnthropicQuick,
    decodeCompletion: (payload, opts) => decodeAnthropicCompletion(payload, { requestModel: opts && opts.requestModel, newId: ProviderWireHooks.makeId, scrub: ProviderWireHooks.redact }),
    createStreamDecoder: opts => createAnthropicStreamDecoder({ ...opts, newId: ProviderWireHooks.makeId, scrub: ProviderWireHooks.redact }),
    normalizeUsage: normalizeAnthropicUsage,
    // thinking 的文字照旧进 reasoning_content(界面、摘要都认它);带签名的内容块原样进 providerBlocks,供同一段工具循环里回放。
    assistantHistoryFields: call => ({ ...reasoningContentField(call), ...(call && call.providerBlocks ? { providerBlocks: call.providerBlocks } : {}) }),
    retryOn400: anthropicRetryBodyOn400,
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
