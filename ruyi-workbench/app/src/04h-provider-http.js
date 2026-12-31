// ── 架构还债批 2 · A:OpenAI 兼容服务商 HTTP 路径的原语只有这一个住处 ─────────────────────────────────────
const ProviderMediaHooks = {};
// 修前这套东西散在五个模块:端点 URL 归一化住在 CLI 引擎文件(05),请求头(content-type + Bearer + 自定义头)
// 在 05/06/07/08/09/10 各手写一份,非流式补全的「fetch + 超时 AbortController + 读回体」在 05 与 06 各一份,
// 子代理的瞬时错误重试(08)与 Claude CLI 子代理的重试(07)各写一个 while/for 循环、各带一份可被中止的退避睡眠。
// 这里只收【原语】,纯搬家、逐字节同形:同样的 URL、同样的头(键序也同)、同样的请求体、同样的错误文本。
// 拼提示词/解析业务回体的外壳仍留在各自的模块里(它们依赖 05/06/07 的提示词与协议翻译,挪到这里会造前向边)。
//
// 为什么排在 04f 之后、05 之前:所有消费者(05/06/06d/07/08/09/10)都在它后面,全是后向边;而它自己
// 81-P2: 出站正文经无应用状态的 PrivacyGateway;其宿主经 Hooks 注入。仍不直接引用配置、会话或日志,回体原样交回。
// 只允许依赖环外的原语,不扩大既有唯一 SCC。需要应用模块的符号时留在调用方或注入宿主中。

// Normalize a provider base URL to the OpenAI "/v1" level so we can append /chat/completions or /models.
// Keeps an existing /vN (or /compatible-mode/v1) segment; otherwise appends /v1.
function providerBaseWithV1(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  // Google 的 OpenAI 兼容地址不以 /vN 结尾(…/v1beta/openai、Vertex 的 …/endpoints/openapi):修前后面被多拼一段 /v1,每个请求都是 404。
  if (/^https:\/\/generativelanguage\.googleapis\.com(?:\/v1(?:beta)?)?$/i.test(b)) return 'https://generativelanguage.googleapis.com/v1beta/openai';
  if (/\/v\d+(?:(?:alpha|beta)\d*)?(?:\/openai|\/projects\/.+\/endpoints\/[^/]+)?$/i.test(b)) return b;
  return b + '/v1';
}
// v1.7-对抗轮(open-risk):Responses API 端点 URL —— 官方 OpenAI SDK 示例 base_url 就是
// `https://api.deepseek.com`(无 /v1),SDK 直接拼 `/responses`。为与官方逐字节一致(且不依赖
// "/v1/responses 是否被接受"这一无官方明文的事实),responses 走【原样 baseUrl + /responses】,
// 只有 chat 走 providerBaseWithV1。若用户 baseUrl 自带 /vN 段则原样保留(拼出 /vN/responses,
// 与 chat 的保留策略对称)。例外只有 OpenAI 自己:它的端点只在 /v1 下(根地址拼出来的 /responses 是 404),填根地址时替用户补上。
function providerResponsesBase(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/api\.openai\.com$/i.test(b) ? b + '/v1' : b;
}
// 按协议取端点 base:responses → 原样 base;chat → 归一到 /vN。修前五处各写一遍这个三元式。
function providerApiBase(baseUrl, responses) {
  return responses ? providerResponsesBase(baseUrl) : providerBaseWithV1(baseUrl);
}
// 以上三个只认一段地址文字(怎么补全)。真正要请求的地址由整家服务决定(01w):照写的地址、网址参数都在那里,所以下面的
// 函数收整个服务商对象;给一段文字 = 一家什么都没另设的服务。
// 补全端点的完整 URL:没有地址 → ''(调用方据此报「provider base URL is not set」)。
function providerCompletionUrl(service, responses) {
  return ProviderConnection.address(service, address => {
    const base = providerApiBase(address, responses);
    return base ? base + (responses ? '/responses' : '/chat/completions') : '';
  }, true);
}
// 同一家服务的另一个端点({v1} 之后的 path;'' = 只要那一级,不带参数):模型清单、语音、图片。「照这个地址」只管对话,不管它们。
function providerServiceUrl(service, path) {
  return ProviderConnection.address(path ? service : ProviderConnection.withoutQuery(service), address => {
    const base = providerBaseWithV1(address);
    return base && base + path;
  });
}
// 显示、日志与粘住键用的 base:不带参数;照写的地址就是它自己。
function providerShownBase(service, responses) {
  return ProviderConnection.address(ProviderConnection.withoutQuery(service), address => providerApiBase(address, responses), true);
}
// 出站请求头:content-type、再密钥(缺省 Bearer;apiKey 去空白;空 key = keyOptional 端点,不带)、最后自定义头
// (providers[].extraHeaders)—— 名字不分大小写,用户写的为准。键序即插入序。
// (语音转写 05 transcribeAudioViaProvider 是 multipart、头序不同,走 01w headersKeyLast。)
function providerRequestHeaders(provider) {
  return ProviderConnection.headers(provider, { fixed: { 'content-type': 'application/json' } });
}
// Requests of a service stay with the address that was entered. Inside the same origin a redirect is followed as fetch follows
// it; to another host, port or scheme it stops with provider.redirected and names the target, so that a person can enter that
// address. One step is no other party and only a safer way: http://host -> https://host (usual ports). It is followed with the
// key and the headers, unless the question to the model would lose its body on the way (301-303). A request that carries
// nothing of the user's (no key, no header or parameter of his) goes the way it always did.
const PROVIDER_PLAIN_HEADERS = new Set(['content-type', 'content-length', 'accept', 'anthropic-version', 'anthropic-beta', 'x-ruyi-hyperlink']);
function providerCarriesOwn(url, headers) {
  const names = typeof headers?.keys === 'function' ? [...headers.keys()] : Object.keys(headers || {});
  return String(url).includes('?') || names.some(name => !PROVIDER_PLAIN_HEADERS.has(name.toLowerCase()));
}
function providerRedirected(status, next) {
  const target = next.protocol + '//' + next.host;
  return Object.assign(new Error('HTTP ' + status + ': provider.redirected: the service answered with another address (' + target + '). Requests stay with the address that was entered; if the other one is right, enter it.'),
    { code: 'provider.redirected', target, status });
}
async function providerFetch(url, init) {
  // redirect: 'error' (pictures, prepared media) is not passed on: fetch would only say "fetch failed". Such a request stops at
  // any redirect, here, where the other address can be named.
  const stop = init.redirect === 'error';
  if (init.redirect && !stop || !providerCarriesOwn(url, init.headers)) return fetch(url, init);
  let target = url, request = { ...init, redirect: 'manual' };
  for (let hop = 0; ; hop++) {
    const response = await fetch(target, request), status = response?.status;
    const location = [301, 302, 303, 307, 308].includes(status) && response.headers?.get?.('location');
    if (!location) return response;
    await response.body?.cancel?.();
    const { URL: HopUrl } = require('node:url'), from = new HopUrl(String(target)); let next; try { next = new HopUrl(location, from); } catch { next = from; }
    const secured = from.protocol === 'http:' && next.protocol === 'https:' && next.hostname === from.hostname && !from.port && !next.port && (status > 303 || request.method !== 'POST');
    if (stop || next.origin !== from.origin && !secured || hop >= 5) throw providerRedirected(status, next);
    if (status === 303 || status < 303 && request.method === 'POST') {   // what fetch does: these become a GET without a body
      const { body, ...rest } = request;
      const kept = typeof rest.headers?.entries === 'function' ? [...rest.headers.entries()] : Object.entries(rest.headers || {});
      request = { ...rest, method: 'GET', headers: Object.fromEntries(kept.filter(([name]) => !/^content-/i.test(name))) };
    }
    target = next.href;
  }
}
// An error reply may repeat what was sent. The key, the header and parameter values of the service leave it here, before any
// caller shows, keeps or logs it.
async function providerCleanReply(response, headers) {
  const service = response && response.ok === false && typeof response.text === 'function' && ProviderConnection.serviceOf(headers);
  if (!service || !ProviderConnection.secretValues(service).length) return response;
  let said = ''; try { said = providerScrubSecrets(await response.text(), service); } catch { /* the callers treat an unreadable reply as empty */ }
  const { status, statusText = '' } = response;
  try { return new Response(said || null, { status, statusText, headers: response.headers }); }
  catch { return { ok: false, status, statusText, headers: response.headers, body: null, text: async () => said, json: async () => JSON.parse(said), clone() { return this; } }; }
}
// The same for a failure that comes inside of an answer (HTTP 200 with an error in it, whole or as one event of a stream).
// Answers are not touched, and the object itself comes back when nothing of the service was in it.
function providerCleanFailure(payload, headers) {
  if (!payload || typeof payload !== 'object') return payload;
  // Responses gateways also use last_error, or a failed frame with details outside the error object.
  const failed = payload.error || payload.last_error || payload.response?.error || payload.response?.last_error
    || payload.type === 'response.failed' || /^failed$/i.test(payload.status) || /^failed$/i.test(payload.response?.status)
    || payload.choices?.[0]?.error || payload.type === 'error' || Number(payload.base_resp?.status_code) > 0;
  const service = failed && ProviderConnection.serviceOf(headers);
  if (!service) return payload;
  try { const said = JSON.stringify(payload), clean = providerScrubSecrets(said, service); return clean === said ? payload : JSON.parse(clean); }
  catch { return { type: 'error', error: { message: 'the service reported an error' } }; }
}
// 有的端点／代理不理 stream:false 照样回 SSE:把 data: 行里的 delta 拼起来当一份非流式回体,别白白当成空。
function providerSseAsCompletion(raw) {
  let content = '', usage = null;
  for (const line of String(raw || '').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    let ev = null; try { ev = JSON.parse(payload); } catch { ev = null; }
    if (!ev) continue;
    const d = ev.choices && ev.choices[0] && ev.choices[0].delta;
    if (d && typeof d.content === 'string') content += d.content;
    if (ev.usage && typeof ev.usage === 'object') usage = ev.usage;
  }
  return { choices: [{ message: { content } }], usage };
}
// Node gives up on an answer that does not begin, or pauses, for 300 seconds. A model on an ordinary computer can need longer, and how long silence
// may last is a setting of the person (turnIdleTimeoutMs, at most an hour), which the turns watch themselves. So a request to a model waits a little
// longer than that. It goes the way of all others: whoever stands in Node's slot (a proxy, 11h) gets it, with these two limits written on it.
function patientDispatcher() {
  const slot = Object.getOwnPropertySymbols(globalThis).filter(symbol => /^Symbol\(undici\.globalDispatcher\.\d+\)$/.test(String(symbol))).pop();
  return slot ? { dispatcher: { dispatch: (options, handler) => globalThis[slot].dispatch({ ...options, headersTimeout: 3660000, bodyTimeout: 3660000 }, handler) } } : {};
}
// 单次模型 JSON POST 的最终发送边界。调用方持有头、信号、协议与重试/读体生命周期。
// 异步保护完成后先编码，再检查当前策略，直接提交 fetch；不得返回正文让调用方 await 后另发。
async function providerModelPostOnce({ url, headers, body, signal, assertRequest, nativeMedia = false }) {
  const postPreparedBody = async () => {
    const policyGuard = typeof PrivacyGateway !== 'undefined' ? PrivacyGateway.disclosurePolicyGuard() : null;
    if (signal?.aborted) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    const prepared = typeof PrivacyGateway !== 'undefined' ? await PrivacyGateway.beforeModelRequest(body, { signal }) : body;
    let media = null;
    try {
    if (typeof ProviderMediaHooks.beforeModelPost === 'function')
      media = await ProviderMediaHooks.beforeModelPost({ body: prepared, url, headers, signal });
    const encoded = JSON.stringify(media ? media.body : prepared);
    const dispatch = typeof ModelDispatchContext !== 'undefined' && ModelDispatchContext.current();
    const dispatchFence = dispatch ? await dispatch.prepare() : null;
    if (signal?.aborted) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
    if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertPolicyAvailable();
    if (policyGuard) policyGuard();
    // No await between the final source/policy/processor/artifact check and fetch.
    // Encoding and the preceding async storage borrow cannot leave stale authority.
    if (media) media.assert();
    if (assertRequest) assertRequest();
    const pictures = ProviderMediaHooks.assertPictures?.(prepared, headers);
    try {
      if (media?.submit) media.submit();
      if (dispatch) dispatch.assert(dispatchFence);
      if (assertRequest) assertRequest();
      // Media authority is bound to this exact URL. A redirect would submit the
      // same prepared bytes to a different recipient outside the final fence.
      const response = await providerFetch(url, { method: 'POST', headers, body: encoded, signal, ...patientDispatcher(),
        ...(pictures || nativeMedia || media && media.body !== prepared ? { redirect: 'error' } : {}) });
      if (media?.complete) media.complete(response?.ok === true);
      return await providerCleanReply(response, headers);
    } catch (error) { if (media?.complete) media.complete(false); throw error; }
    } finally { if (media) media.release(); }
  };
  // OFF 也绑定当前策略，拒绝 beforeModelRequest 的 await 期间发生的开启/规则切换。
  // 已有上下文保持原 scope；独立探测沿用 gateway 的 auxiliary fallback。OFF 不建 scope。
  return typeof PrivacyGateway !== 'undefined'
    ? PrivacyGateway.withPolicy(PrivacyGateway.active()?.scopeId || 'auxiliary', postPreparedBody)
    : postPreparedBody();
}
// The only way a recording goes to a recognizer. Protection off: an ordinary fetch, to a component only while the process
// that we started or checked is there (04f). Protection on: only to a
// recipient the gate accepts for exactly this address, and then over that recipient's own direct connection. A form is
// turned into bytes first, so nothing is awaited between the check and the send.
async function sendRecording(url, providerId, init) {
  if (typeof PrivacyGateway === 'undefined') return providerFetch(url, init);
  let direct = init;
  if (PrivacyGateway.protectedNow() && init.body instanceof FormData) {
    const form = new Response(init.body);
    direct = { ...init, headers: { ...init.headers, 'content-type': form.headers.get('content-type') }, body: Buffer.from(await form.arrayBuffer()) };
  }
  const local = PrivacyGateway.mediaRecipient(url, providerId);
  init.signal?.throwIfAborted();
  if (local) return local.send(direct);
  PrivacyGateway.assertAnswering(url, providerId);
  return providerFetch(url, init);
}
// Hosted video belongs to the exact Responses endpoint that receives its reference.
// Expiry also bounds retention if the process stops before DELETE or loses the upload receipt.
async function providerUploadVideo({ chatUrl, headers, signal, assertRequest }, blob, extension) {
  const { URL: FileUrl } = require('node:url');
  const url = new FileUrl('files', chatUrl);
  if (!chatUrl.includes('#')) url.search = new FileUrl(chatUrl).search;   // the parameters of the service belong to every request
  const fileHeaders = new Headers(headers);
  fileHeaders.delete('content-type');
  fileHeaders.delete('content-length');
  const form = new FormData();
  form.set('purpose', 'user_data');
  form.set('expires_after[anchor]', 'created_at');
  form.set('expires_after[seconds]', '3600');
  form.set('file', blob, 'video.' + extension);
  const guard = PrivacyGateway.disclosurePolicyGuard();
  const dispatch = ModelDispatchContext.current();
  const fence = dispatch && await dispatch.prepare();
  guard();
  PrivacyGateway.assertMediaAllowed();
  assertRequest?.();
  signal?.throwIfAborted();
  dispatch?.assert(fence);
  const timeout = AbortSignal.timeout(120000);
  let fileId;
  try {
    const res = await fetch(url, { method: 'POST', redirect: 'error', body: form, headers: fileHeaders,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok) { await res.body?.cancel(); return { failure: 'files_http_' + res.status }; }
    fileId = (await res.json().catch(() => null))?.id;
    // Responses hosted references allow "file" followed by ASCII ID characters
    // without a mandatory separator. Keep longer, delimited IDs on compatible
    // gateways working and never use a provider-supplied path for DELETE.
    if (typeof fileId !== 'string' || !/^file(?:[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}|[-_][a-zA-Z0-9_-]{1,200})$/.test(fileId)) {
      return { failure: 'files_invalid_id' };
    }
  } catch {
    signal?.throwIfAborted();
    return { failure: timeout.aborted ? 'files_timeout' : 'files_transport_error' };
  }
  return { fileId, async release() {
    const own = new FileUrl('files/' + fileId, url); own.search = url.search;
    const res = await fetch(own, { method: 'DELETE', headers: fileHeaders,
      redirect: 'error', signal: AbortSignal.timeout(5000) });
    await res.body?.cancel();
    if (!res.ok && res.status !== 404) throw Error('Video cleanup failed');
  } };
}
// 非流式一次性 POST:超时由 AbortController 管(计时覆盖读回体),回体整段读成文本再试 JSON。
// 调用方也可以带 signal(回合/节点的取消):它与内部超时【合流】到同一个控制器,但两类中止分开记账 ——
// 用户停止 / 节点被停不是「端点慢」,不能报成超时。cancelled / timedOut 原样交回,错误文本仍由调用方自己出
// (05 的改字是 'timeout (20s)',06 的起草是 'draft request timed out (60s)',两者都不许在这里被统一掉)。
// 不抛:fetch/读体之外的异常以 { threw:true, error } 交回。
// sseFallback:回体不是 JSON 但像 SSE 时拼成 chat 形回体(只有 05 的改字开这个口,06 修前就不认 SSE)。
async function providerPostJsonOnce({ url, headers, body, timeoutMs, sseFallback, signal }) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const external = signal && typeof signal.addEventListener === 'function' ? signal : null;
  const abortError = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
  let timedOut = false, cancelled = Boolean(external && external.aborted);
  const onCallerAbort = () => { cancelled = true; try { if (ctrl) ctrl.abort(); } catch { /* ignore */ } };
  const timer = ctrl ? setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch { /* ignore */ } }, timeoutMs) : null;
  if (external && !cancelled) { try { external.addEventListener('abort', onCallerAbort, { once: true }); } catch { /* 非常规宿主:退化成只有内部超时 */ } }
  try {
    // 调用前就取消了:一发都不发(否则会白走一遍隐私闸与媒体钩子,还可能留下审计痕迹)。
    if (cancelled) return { threw: true, cancelled: true, timedOut: false, error: abortError() };
    const res = await providerModelPostOnce({ url, headers, body, signal: ctrl ? ctrl.signal : (external || undefined) });
    let raw = '', readFailed = false;
    if (res) { try { raw = await res.text(); } catch { raw = ''; readFailed = true; } }
    // 读回体期间才被取消:回体多半是空的,不能落成「服务商给了空补全」。
    if (cancelled) return { threw: true, cancelled: true, timedOut: false, error: abortError() };
    // 读回体时才到的超时同理:计时覆盖读回体,读不出来就是超时,不是「空补全」。
    if (timedOut && (readFailed || !raw)) return { threw: true, cancelled: false, timedOut: true, error: abortError() };
    let parsed = null; try { parsed = providerCleanFailure(JSON.parse(raw), headers); } catch { parsed = null; }
    if (sseFallback && !parsed && /(^|\n)data:/.test(raw)) parsed = providerSseAsCompletion(raw);
    return { res, status: res ? res.status : undefined, ok: Boolean(res && res.ok), raw, parsed };
  } catch (e) {
    return { threw: true, error: e, cancelled, timedOut };
  } finally {
    if (timer) clearTimeout(timer);
    // 调用方的 signal 往往活得很久(回合级控制器):不摘监听器就是每发一次漏一个闭包。
    if (external) { try { external.removeEventListener('abort', onCallerAbort); } catch { /* ignore */ } }
  }
}

// ── 瞬时错误重试策略(一份) ─────────────────────────────────────────────────────────────────────────────
// OpenAI 路径的「瞬时」口径(修前写在 08 子代理循环里):首字节前的连接/TLS 失败(openAiStreamOnce 结构化交回的
// transportError)、网关不可用 502/503/504(failoverStatus)、限流 429。流式已开始后的错误 openAiStreamOnce 直接抛出,
// 根本到不了这里 —— 防重放是结构性的,不靠这个判据。
// 529 是 Anthropic 的「服务过载」(58 号批 2;流内 overloaded_error 在还没吐内容时也报成 HTTP 529),对别的协议无害。
// 500 / 408 / 520–524 同样多半是一阵子的事:修前长任务里一次 500 就把整回合打死。还没有任何输出就断掉的流由 07 报成 transportError。
// 状态码只认【开头】的 `HTTP <nnn>`:openAiStreamOnce / 04i 解码器报的 httpError 恒以它起头;流内错误(已吐过内容)写成
// 'Provider stream error: …' / 'Anthropic stream error: …',错误正文里完全可能引用别处的 "HTTP 429" —— 不锚定就把这种
// 「已显示内容的流内失败」误判成瞬时失败重放一遍。
function providerCallIsTransient(call) {
  if (call?.clientRestricted || call?.hadOutput === true) return false;
  const he0 = String((call && call.httpError) || '');
  const status0 = Number((/^\s*HTTP (\d{3})\b/.exec(he0) || [])[1]);
  return Boolean(call && (call.transportError || call.failoverStatus || PROVIDER_TRANSIENT_STATUSES.has(status0)) && !providerOutOfCredit(he0));
}
// 服务答了,但拒绝这把密钥、这个账号、这种客户端('refused'),或者账号没有余额('credit'):把同一发再问它一次没有用,
// 换一家或换个模型可能就行。别的失败交回 ''。只给管家的备选列表用(09)。凡是 403 都算,有的服务商用它回内容审核;
// 参数被拒(400 / 422)、模型不存在(404)不算,照旧停在原来那家。
function providerRefusal(call) {
  if (!call || call.hadOutput === true) return '';
  const said = String(call.httpError || '');
  if (providerOutOfCredit(said)) return 'credit';
  return call.clientRestricted === true || /^\s*HTTP 40[13]\b/.test(said) ? 'refused' : '';
}
// 408 与 5xx 里「再发一次多半就好」的几种;520–524 是 Cloudflare 报的源站不可达 / 超时。
const PROVIDER_TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529]);
// 没有余额:各家状态码不一(OpenAI 429 insufficient_quota、DeepSeek 402、Anthropic 400、阿里 / 火山 400·403),等多久都不会好,不重试。
// 「exceeded your current quota / billing」单独出现时不算准:Gemini 的每分钟限流也这么写,报文里有「多久后再试」的按限流处理。
function providerOutOfCredit(httpError) {
  const said = String(httpError || '');
  if (!/^\s*HTTP 4\d\d\b/.test(said)) return false;
  if (/^\s*HTTP 402\b/.test(said)) return true;
  if (/insufficient[_ -]?(?:quota|balance|credits?|funds)|credit balance is too low|\barrearage\b|overdue[_ -]?(?:balance|payment)|account[_ ]?overdue|余额不足|余额已用完|欠费/i.test(said)) return true;
  return /exceeded your current quota|\bbilling\b/i.test(said) && /^\s*HTTP 429\b/.test(said) && !/retry[_ ]?(?:delay|after|in\b)|per[_ ]?(?:minute|day)|RESOURCE_EXHAUSTED/i.test(said);
}
// 把【本次请求带出去的凭据】(密钥,没标「不是密码」的请求头与网址参数的值;01w secretValues)在文本里按字面抹掉。redact() 的模式表认的是常见形态
// (sk- / Bearer / 「key: 值」标签…),服务商把 key 回显成别的形态(zk9.xxx、前面是「key=」而不是标签)时它抹不掉 —— 「测试连接」把
// 服务商报文的前 300 字原样回给界面,所以先按字面抹、再过 redact()。短于 6 个字符的值不抹(免得把「k」「1」之类处处替换);
// 「Bearer xxx」「Basic xxx」形的头值连同它去掉前缀后的部分一起抹。对方可能用另一种写法抄回来(网址编码、JSON 转义、网页实体),
// 各种写法都认(01w scrub)。
function providerScrubSecrets(source, provider) {   // 形参不叫 text:裸 text 会被依赖扫描器记成一条 04h → 00-boot 的边(见 04i-provider-wire.js 头注)
  // The verification link in a 403 can carry the provider organization's ID.
  // Keep the administrator's destination, never store the private query in a thread or report.
  const said = String(source == null ? '' : source).replace(/(https:\/\/portal\.anthropic\.com\/verify)\?[^\s"'<>\\]+/gi, '$1');
  return provider && typeof provider === 'object' ? ProviderConnection.scrub(said, provider, '«redacted»') : said;
}
// 服务商 Retry-After(429/503 常带):`retry-after-ms`(OpenAI 系,毫秒)优先,其次 `retry-after`(整数/小数秒,或 HTTP 日期)。
// 封顶 maxMs(缺省 30 s):退避睡眠要可被停止截断、且不能让一回合被一个离谱的头挂住。认不出 / 非正 → 0(调用方回落自己的退避)。
// getHeader(name) 是 res.headers.get 的形状(调用方包一层,本函数不碰 Response)。
function providerRetryAfterMs(getHeader, nowMs, maxMs) {
  const cap = Number.isFinite(Number(maxMs)) && Number(maxMs) > 0 ? Number(maxMs) : 30000;
  const read = name => { try { return String(getHeader(name) == null ? '' : getHeader(name)).trim(); } catch { return ''; } };
  const ms = read('retry-after-ms');
  if (/^\d+(?:\.\d+)?$/.test(ms) && Number(ms) > 0) return Math.min(cap, Math.round(Number(ms)));
  const ra = read('retry-after');
  if (!ra) return 0;
  if (/^\d+(?:\.\d+)?$/.test(ra)) { const n = Number(ra) * 1000; return n > 0 ? Math.min(cap, Math.round(n)) : 0; }
  const at = Date.parse(ra);
  if (!Number.isFinite(at)) return 0;
  const wait = at - (Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now());
  return wait > 0 ? Math.min(cap, Math.round(wait)) : 0;
}
// 抛出的错误的人话文本:message 之外带上 cause 里的真因。undici 在响应流中途断线时对 reader.read() 抛 TypeError('terminated'),
// 真正的原因(SocketError 'other side closed' / UND_ERR_SOCKET / ECONNRESET)只挂在 e.cause —— 只取 e.message 用户看到的就是
// 一个孤零零的 "terminated",errorClass 也认不出是掉线。message 里已经包含 cause 文字的不重复追加。
function providerThrownErrorText(e) {
  const msg = e && e.message ? String(e.message) : String(e == null ? '' : e);
  const cause = e && typeof e === 'object' ? e.cause : null;
  if (!cause) return msg;
  const causeMsg = typeof cause === 'string' ? cause : (cause && cause.message ? String(cause.message) : '');
  const causeCode = cause && typeof cause === 'object' && cause.code ? String(cause.code) : '';
  const extra = [causeCode, causeMsg].filter(part => part && !msg.includes(part)).join(' ');
  return extra ? `${msg} (${extra})` : msg;
}
function providerConnectionReset(error) {
  if (error?.name === 'AbortError') return false;
  return /\b(?:ECONNRESET|UND_ERR_SOCKET|EPIPE|terminated)\b|socket hang up|other side closed/i
    .test(String(error?.code || '') + ' ' + providerThrownErrorText(error));
}
// 服务商地址是不是本机 / 局域网:回环、RFC1918、链路本地、CGNAT、*.local 等内网后缀、单标签主机名(`ollama`、`nas`)。
// 这类端点能应答只说明「本机/内网通」,证明不了公网可达 —— 联网探测不能拿它当锚点(06 networkAnchors)。解析不了 → false(按公网处理,保持原行为)。
const PROVIDER_LAN_HOST_SUFFIXES = ['.localhost', '.local', '.lan', '.internal', '.localdomain', '.home.arpa'];
function providerBaseIsLocalOrLan(baseUrl) {
  // 手工取主机名,不用全局 URL:本模块零出边(URL 在 00-boot 里是个顶层符号,一引用就多一条 04h → 00-boot 的边、把本模块拖进依赖环)。
  // 形状:[协议://][userinfo@]主机[:端口][/路径];主机可以是 [IPv6];没写协议的 `localhost:11434/v1` 也认。
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/?#]*@)?(\[[^\]]*\]|[^:/?#]*)/i.exec(String(baseUrl || '').trim());
  const host = String(m ? m[1] : '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return false;
  if (host === 'localhost' || PROVIDER_LAN_HOST_SUFFIXES.some(suffix => host.endsWith(suffix))) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = v4.slice(1).map(Number);
    return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    if (/^f[cd][0-9a-f]{0,2}:/.test(host) || /^fe[89ab][0-9a-f]?:/.test(host)) return true;   // fc00::/7 唯一本地、fe80::/10 链路本地
    // IPv4 映射地址:WHATWG URL 会把 ::ffff:127.0.0.1 规范成十六进制的 ::ffff:7f00:1,两种写法都认。
    const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
    if (dotted) return providerBaseIsLocalOrLan('http://' + dotted[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (hex) { const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16); return providerBaseIsLocalOrLan(`http://${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`); }
    return false;
  }
  return !host.includes('.');   // 单标签主机名:只有本机 / 内网 DNS 或 hosts 解析得了
}
// 可被中止截断的退避睡眠。与修前两份手写逐字同形:signal 已经 aborted 时监听器永不触发,睡满整段
// (两处调用方都在睡前/睡后自己查中止,这个细节不能在这里「顺手修好」,否则事件时序会变)。
function abortableDelay(ms, signal) {
  return new Promise(r => {
    const t = setTimeout(r, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
  });
}
// 有界重试骨架。每一轮:先查 isAborted(真 → 立即交回 { aborted:true });再 attempt;再 classify 裁决:
//   'retry' —— 可重试的瞬时失败:未超 maxRetries 就 retries+1、onRetry(result, retries)、睡 backoffMs(retries) 后重来;
//              超了就按终局交回;
//   'again' —— 立即、不计数、不睡地重来一次(08 的「工具被拒 → 去掉工具再打一次」,由 classify 自己保证只给一次);
//   其他   —— 终局,原样交回。
// retries 从 0 计;backoffMs 收到的是本次重试的序号(1 起;第二个实参是触发重试的那次结果),所以 08 的 min(2000, 250·n) 与 07 的 min(2000, 300·attempt)
// 都能原样表达。classify 收到 { retries }(本次 attempt 之前已用掉的重试数),07 据此还原它的 attempt 序号。
// 不吞异常:attempt 抛出(流式中途失败)原样上抛,不重试。
async function withTransientRetry({ attempt, classify, maxRetries, backoffMs, signal, isAborted, onRetry, delay }) {
  const pause = typeof delay === 'function' ? delay : abortableDelay;
  let retries = 0, result;
  for (;;) {
    if (typeof isAborted === 'function' && isAborted()) return { aborted: true, result, retries };
    result = await attempt({ retries });
    const verdict = classify(result, { retries });
    if (verdict === 'again') continue;
    if (verdict !== 'retry' || retries >= maxRetries) return { aborted: false, result, retries };
    retries += 1;
    if (typeof onRetry === 'function') onRetry(result, retries);
    // backoffMs 的第二个参数是触发这次重试的结果:服务商回了 Retry-After(result.retryAfterMs)时,调用方据此取 max(自己的退避, 它)。
    // 只收序号的老调用方(08 / 07 CLI 子代理)忽略多出来的实参,行为不变。
    await pause(backoffMs(retries, result), signal);
  }
}
