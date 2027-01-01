// "Test the connection" and "which address will be asked" (plan 167, 3.3). Nothing refers to this module: 13 reaches it through
// ProviderCheckHooks (01w), so it stays outside of every cycle.
//
// Every failure has a stable code; the page says it in its language and puts the next step beside it. A failure also carries
// `request`: what was asked and what came back, without secrets, for the text that a person can copy for the IT of the company.
const ProviderCheck = (() => {
  const REPLY_MAX = 300, OTHER_PLACES_MAX = 6, OTHER_PLACE_MS = 15000;
  const misconfigured = (code, error, more) => ({ ok: false, code, errorClass: 'provider_misconfigured', error, ...more });

  // The address of a request as people may read it: no user name or password, values that are secrets hidden.
  function shownAddress(service, urlOf) {
    const url = safeUrlForDisplay(String(urlOf(ProviderConnection.withoutQuery(service)) || '').split('#')[0]), query = ProviderConnection.shownQuery(service);
    return url && query ? url + (url.includes('?') ? '&' : '?') + query : url;
  }
  function requestReport(service, probe, model) {
    const wire = providerWireProtocol(service), listed = probe.probe !== 'completion';
    return { method: listed ? 'GET' : 'POST', address: shownAddress(service, listed ? wire.modelsUrl : wire.completionUrl), apiStyle: wire.id, ...(listed || !model ? {} : { model }),
      headers: Object.keys(wire.requestHeaders(service, { model })), status: probe.status || 0,
      reply: redact(providerScrubSecrets(String(probe.reply || ''), service)).replace(/\s+/g, ' ').trim().slice(0, REPLY_MAX), ...(probe.cause ? { cause: redact(providerScrubSecrets(probe.cause, service)).slice(0, REPLY_MAX) } : {}) };
  }

  // The service as it would be saved, or the answer that refuses it. Real values stay in here.
  async function serviceOf(raw) {
    const config = await readConfig(), given = providersAsGiven([raw], config)[0];
    // 107-S2(M5):这条路会拿还原后的 key 真的发一次请求 ——「改了地址 + 回传掩码」在这里不是「写错一份配置」而是【当场把真密钥
    // 送出去】。所以先过同一道闸,命中就【不发请求】直接回错。
    const conflicts = maskedSecretConflicts({ providers: [given] }, config);
    if (conflicts.length) return { refused: misconfigured('config.masked_secret_vector_changed', maskedSecretConflictMessage(conflicts), { models: [] }) };
    const real = unmaskProviders([given], config.providers)[0], refusal = providerConnectionRefusal([real], config);
    if (refusal) return { refused: misconfigured(refusal.code, refusal.message, { problems: refusal.params.problems, models: [] }) };
    const service = sanitizeProvider(real);
    return service ? { service, usesSavedKey: String(given.apiKey || '').startsWith(ProviderConnection.MASK) } : { refused: { ok: false, error: 'invalid provider (need at least an id + baseUrl)' } };
  }

  // 401 / 403 while a key was sent: does the reply say that it did not see one? Then it wants it in another place.
  const NOT_SEEN = /(?:missing|\bno\b|without|not (?:provided|found|present|supplied)|must (?:provide|include)|required?|未提供|缺少|没有|未携带|为空)[^.。]{0,40}(?:api[-_ ]?key|token|authorization|credential|header|密钥|令牌|认证|请求头)|(?:api[-_ ]?key|token|authorization|credential|header|密钥|令牌|认证|请求头)[^.。]{0,40}(?:missing|not (?:provided|found|present|supplied)|required|未提供|缺少|为空)/i;
  const CERTIFICATE = /certificate|self[- ]signed|\bCERT_|_CERT\b|UNABLE_TO_(?:GET|VERIFY)|ERR_TLS/i;
  async function explain(service, probe, model) {
    const e = String(probe.error), cause = String(probe.cause || ''), hasKey = !!String(service.apiKey || '').trim();
    // 先按字面抹掉本次请求带出去的值(服务商常把它们回显在报文里,模式表认不全),再过模式表。
    const detail = redact(providerScrubSecrets(e, service)).slice(0, REPLY_MAX);
    const request = requestReport(service, probe, model), others = hasKey ? otherPlaces(service).length : 0;
    const say = (code, error, more) => ({ ...misconfigured(code, error), detail, request, ...more });
    if (probe.code === 'provider.redirected') return say('provider.test_redirected', '它让我们去另一个地址(' + probe.target + ')。请求只发给填写的地址:如果那个才对,就把地址改成它', { target: probe.target });
    // What the settings 「网络」 can do about it, and the proxy a request went through, are known to 11h (ProviderCheckHooks).
    const url = providerWireProtocol(service).completionUrl(service), via = proxyInUse(url);
    const proxied = (code, error) => say(code, error, { errorClass: 'network_down', proxy: via, setting: 'networkProxyMode' });
    if (CERTIFICATE.test(cause)) {
      return typeof ProviderCheckHooks.certificateSwitch === 'function' && ProviderCheckHooks.certificateSwitch()
        ? say('provider.test_certificate', '这个证书不在如意信任的名单里。公司内网常见:打开「信任 Windows 里已装的证书」再试', { setting: 'trustSystemCertificates' })
        : say('provider.test_certificate_unknown', '这个证书不在如意信任的名单里:请公司的 IT 把根证书装进 Windows(' + request.cause + ')');
    }
    if (via && /\bHTTP 407\b|Proxy response \(407\)/.test(e + ' ' + cause)) return proxied('provider.test_proxy_password', '代理 ' + via + ' 要另外的用户名和密码');
    if (via && /Proxy response \(\d{3}\)/.test(cause)) return proxied('provider.test_proxy_refused', '代理 ' + via + ' 没有放行这次请求(' + detail + ')');
    // An explicit organization or client restriction is not a missing credential.
    // Do not offer to move the same credential between headers on these replies.
    if (probe.status === 403 && /\bThis organization can(?:not|['’]t) receive replies from Claude right now\b/i.test(e + ' ' + request.reply)) {
      return say('provider.test_organization_blocked', '服务商的组织暂时无法接收 Claude 的回复。请联系该组织的管理员，或选择其他可用模型。');
    }
    const restriction = providerWireProtocol(service).clientRestriction?.(e + ' ' + request.reply);
    if (restriction) return say('provider.test_client_only', restriction);
    if (providerOutOfCredit(e)) return say('provider.test_no_credit', '账户余额不足或额度用尽(' + detail + '):请充值或提高额度', { errorClass: 'provider_no_credit' });
    if (/\bHTTP 40[13]\b|unauthorized|authentication/i.test(e)) {
      const notSeen = hasKey && NOT_SEEN.test(e + ' ' + request.reply), noModel = !model && !service.models?.[0]?.id;
      if (notSeen && others && noModel) return say('provider.test_needs_model', '请先填写模型名再测试');
      return notSeen ? say('provider.test_key_place', '它要的可能不是这种给法(' + detail + '):密钥可能要放在别的请求头里', { others })
        : say('provider.test_unauthorized', '密钥无效或无权限(' + detail + '):请检查 API Key 是否正确、是否有额度/权限', { others: noModel ? 0 : others });
    }
    // 补全试探的 404 若正文点名了模型(Anthropic 官方 / OpenAI / vLLM 对未知模型都回 404)是「模型名」的问题,不是地址;
    // 裸 404(地址 / 路径错)正文里没有独立的 model 一词。model 后面接 _ 的(model_not_found)照算,models / remodel 不算。
    const completion = probe.probe === 'completion';
    if (completion && /\bHTTP 404\b/.test(e) && /(?<![a-z])model(?![a-z])/i.test(e)) return say('provider.test_model_rejected', '模型名可能不对(' + detail + ')');
    if (/\bHTTP 404\b/i.test(e)) return say('provider.test_not_found', '端点地址可能不对(' + detail + '):实际请求的是 ' + request.address, { address: request.address, canBeExact: service.connection?.exact !== true && !/#/.test(service.baseUrl) });
    if (completion && /\bHTTP 4\d\d\b/.test(e) && /model/i.test(e)) return say('provider.test_model_rejected', '模型名可能不对(' + detail + ')');
    if (/timeout|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/i.test(e)) {
      if (via) return proxied('provider.test_proxy_failed', '连不上端点(' + detail + ')。这次请求经过代理 ' + via + ',没有得到回答');
      const proxy = await proxyOfComputer(url);
      return proxy ? say('provider.test_unreachable_proxy', '连不上端点(' + detail + ')。这台电脑设了代理(' + proxy + '),这次没有走它。要走它试试吗?', { errorClass: 'network_down', proxy, setting: 'networkProxyMode' })
        : say('provider.test_unreachable', '连不上端点(' + detail + '):检查网络与 Base URL,内网端点确认可达', { errorClass: 'network_down' });
    }
    return { ok: false, code: 'provider.test_failed', errorClass: /\bHTTP 429\b/.test(e) ? 'rate_limited' : 'provider_error', error: detail, detail, request };
  }
  function proxyInUse(url) {
    try { return String((typeof ProviderCheckHooks.proxyInUse === 'function' && ProviderCheckHooks.proxyInUse(url)) || ''); } catch { return ''; }
  }
  // The proxy this computer has and Ruyi does not use (11h answers '' while the setting is on).
  async function proxyOfComputer(url) {
    try { return String((typeof ProviderCheckHooks.computerProxy === 'function' && await ProviderCheckHooks.computerProxy(url)) || ''); } catch { return ''; }
  }

  // 先列模型清单(顺带回填下拉),再用填好的模型按选定的协议发一次最小补全。修前有清单就算通:清单不分协议、有的网关还不查密钥,
  // 协议选错时测试说成功、之后每个回合都 404。没有清单的端点(多数 Anthropic 兼容网关)必须填了模型才测得了。
  async function test(service, single = false, sample = false, signal, completionOnly = false) {
    const selected = completionOnly && single && service.model;
    let probe = selected ? { ok: true, models: [] } : await fetchOpenAiModels(service, 6000, { reply: true, signal });
    if (signal?.aborted) return;
    // The list decides nothing where its address is of our making (an exact address), or where it leads away while the model is known: the question to the model does.
    const exact = service.connection?.exact === true || (probe.code === 'provider.redirected' && Boolean(service.model || service.models?.[0]?.id));
    const modelsMissing = probe.ok ? !selected && !probe.models?.length : exact || probe.notAList === true || /\bHTTP (?:404|405|501)\b/.test(String(probe.error || ''));
    const apiStyle = normalizeProviderApiStyle(service.apiStyle);
    const model = String(service.model || (modelsMissing && service.models && service.models[0] && service.models[0].id) || '').trim();
    if (modelsMissing && !model) return misconfigured('provider.test_needs_model', '这个端点不提供模型清单:请先填写模型名再测试', { apiStyle, models: [] });
    // 只做语音识别的模型没有对话接口,拿它发补全必然 404:清单拿到了就是通了;清单也拿不到时按清单那一次的报错说。
    const caps = (service.models || []).find(m => m && m.id === model)?.caps;
    const speech = Array.isArray(caps) && caps.length > 0 && caps.every(cap => cap === 'asr' || cap === 'asr-stream');
    if (speech && probe.ok) return { ok: true, models: probe.models || [], model, apiStyle };
    if (!speech && (modelsMissing || (probe.ok && model))) {
      const listed = modelsMissing ? { models: [], modelsUnavailable: true } : { models: probe.models };
      const reach = await probeProviderCompletion(service, model, 15000, sample, signal);
      if (signal?.aborted) return;
      if (reach.ok) return { ok: true, ...listed, probe: 'completion', answered: reach.answered === true, model, apiStyle, ...(sample && reach.sample ? { sample: reach.sample } : {}) };
      // 清单拿到了、只是模型 15 秒内没答完:多半是本机模型还在装载。地址与密钥没有问题,不报失败,界面补一句。
      if (!modelsMissing && reach.error === 'timeout') return { ok: true, ...listed, probe: 'completion', model, apiStyle, modelSlow: true };
      // 404 / 405:这个地址多半说的是另一种协议。另外两种各试一次,有应答的就点名。
      const others = !single && /\bHTTP 40[45]\b/.test(String(reach.error || '')) ? Object.keys(PROVIDER_WIRE_PROTOCOLS).filter(style => style !== apiStyle) : [];
      const answers = await Promise.all(others.map(style => probeProviderCompletion({ ...service, apiStyle: style }, model, 8000, false, signal)));
      const workingApiStyle = others.find((style, i) => answers[i].ok);
      if (workingApiStyle) return misconfigured('provider.test_wrong_protocol', '协议选错了:这个地址用的是 ' + workingApiStyle + ' 协议', { apiStyle, workingApiStyle, model, models: listed.models });
      probe = { ...reach, ok: false, reply: String(reach.error || '').replace(/^HTTP \d{3}(?:: )?/, ''), models: listed.models, probe: 'completion', model };
    }
    if (probe.ok || !probe.error) return probe;
    return { models: probe.models || [], ...(probe.probe ? { probe: probe.probe, model } : {}), ...await explain(service, probe, model), apiStyle };
  }

  // Other places for the key at the same address. The one in use is left out; "no key" only where the user's own headers are sent.
  function otherPlaces(service) {
    const fixed = { auth: service.connection?.auth, authHeader: service.connection?.authHeader }, at = place => JSON.stringify(Object.entries(providerWireProtocol(service).requestHeaders({ ...service, connection: { ...service.connection, ...place } }, {})).sort());
    const now = at(fixed);
    return [{ auth: 'bearer' }, { auth: 'x-api-key' }, { auth: 'api-key' }, { auth: 'header', authHeader: 'Authorization' }, { auth: 'header', authHeader: 'Token' },
      ...(Object.keys(service.extraHeaders || {}).length ? [{ auth: 'none' }] : [])].filter(place => at(place) !== now).slice(0, OTHER_PLACES_MAX);
  }
  async function tryOtherPlaces(service, usesSavedKey, sample, signal) {
    const model = String(service.model || service.models?.[0]?.id || '').trim();
    if (!model) return misconfigured('provider.test_needs_model', '请先填写模型名再测试', { models: [] });
    let asked = 0, reach = null;
    for (const place of otherPlaces(service)) {
      if (signal.aborted) return;
      asked++;
      reach = await probeProviderCompletion({ ...service, connection: { ...service.connection, authHeader: undefined, ...place } }, model, OTHER_PLACE_MS, sample, signal);
      if (signal.aborted) return;
      if (reach.ok) return { ok: true, ...place, asked, model, answered: reach.answered === true, ...(sample && reach.sample ? { sample: reach.sample } : {}), remembered: usesSavedKey && await remember(service, place) };
      if (!reach.status) break;   // nobody answers there: more questions would say nothing
    }
    return misconfigured('provider.test_no_place', '换了 ' + asked + ' 种给法,它都不认', { asked, models: [], ...(reach ? { request: requestReport(service, { ...reach, probe: 'completion', reply: String(reach.error || '').replace(/^HTTP \d{3}(?:: )?/, '') }, model) } : {}) });
  }
  // The person pressed "try another way" for the service as it is saved: what works is kept with it. For a draft with a new key
  // the page puts it into the draft.
  async function remember(service, place) {
    const done = await mutateConfig(async config => {
      const saved = (config.providers || []).find(p => p.id === service.id);
      if (!saved || saved.apiKey !== service.apiKey || !ProviderConnection.notWidened({ ...service, connection: { ...service.connection } }, saved)) return { abort: true };
      saved.connection = { ...(saved.connection || {}), authHeader: undefined, ...place };
      return {};
    }, { by: 'you' });
    return done.ok;
  }

  // What the card shows under the address, and what is wrong with the rows, both by the functions that build the request.
  // `connection` holds only what the page itself sent (masks stay masks): after an address was typed with parameters the page
  // takes the rows from here.
  async function address(raw) {
    const config = await readConfig(), given = providersAsGiven([raw], config)[0];
    if (!given || typeof given !== 'object') return { ok: false, error: 'invalid provider' };
    const saved = (config.providers || []).find(p => p.id === given.id), wire = providerWireProtocol(given);
    const real = unmaskProviders([given], config.providers)[0];
    return { ok: true, address: shownAddress(given, wire.completionUrl), exact: given.connection.exact === true || String(given.baseUrl || '').includes('#'),
      baseUrl: safeUrlForDisplay(given.baseUrl || ''), connection: { ...given.connection, exactBackups: given.connection.exactBackups.map(safeUrlForDisplay) },
      extraBaseUrls: (given.extraBaseUrls || []).map(safeUrlForDisplay), problems: [...ProviderConnectionCheck.problems(real, saved), ...ProviderConnection.valuesToTypeAgain(given, saved)] };
  }

  async function handleProviderCheckApiRoutes(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/provider/test') {
      // Test a provider's base URL + key. Body: { provider } (saved or draft) or a bare provider; otherPlaces: true tries other places for the key.
      const closed = new AbortController(), { signal } = closed;
      res.once('close', () => { if (!res.writableFinished) closed.abort(); });
      const body = await readJsonBody(req), { service, usesSavedKey, refused } = await serviceOf((body && body.provider) || body);
      if (res.destroyed || signal.aborted) return true;
      const result = refused || (body.otherPlaces === true ? await tryOtherPlaces(service, usesSavedKey, body.sample === true, signal)
        : await test(service, body.single === true, body.sample === true, signal, body.completionOnly === true));
      if (signal.aborted) return true;
      if (!refused && body.otherPlaces !== true) await ServiceStateHooks.tested?.(service, result);
      send(res, json(result));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/provider/address') {
      const body = await readJsonBody(req);
      send(res, json(await address((body && body.provider) || body)));
      return true;
    }
    return false;
  }
  return Object.freeze({ handleApiRoutes: handleProviderCheckApiRoutes, test, address });
})();
Object.assign(ProviderCheckHooks, { handleApiRoutes: ProviderCheck.handleApiRoutes });
