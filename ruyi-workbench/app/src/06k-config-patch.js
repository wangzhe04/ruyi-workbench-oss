// ============================================================================
// 架构还债批 2 B2:配置补丁的落盘与副作用 —— 配置域的业务规则,不是传输层的事。
//
// applyConfigPatch 原先住在 13-http-router.js:掩码密钥冲突检测、toolbox- 服务商归属、服务商缩水自动备份 +
// 审计事件、Claude CLI / agent roles / MCP 同步触发,全是配置域的规矩;13l 的 steward_config_set 为了走同一条
// 落盘路径,只能回头伸进路由文件里调它。现在它住在这里,路由层只剩 body 解析与错误翻译。
//
// 为什么是一个排在 06j 之后的独立模块、而不是塞进 01-config.js:
//   · 它要调 02(rememberLastUsedEngineRoute / sessionEngineRouteFromConfig)、05(掩码三件)、06i(StewardHooks):
//     放在 01 里就是 01->02、01->06i 两条新前向边;放在这里全是后向边。
//   · 两个调用方(13、13l)若直接引用 applyConfigPatch,本模块就会经 13 -> 06k -> 01 被卷进唯一的大 SCC(已在
//     上限 32)。所以调用方经 01 的 ConfigPatchHooks 调(与 06j / 13t 同一个模具),本模块零入边、不进任何环。
// ============================================================================

// 第 116 波 116-2e:POST /api/config 的落盘与全部副作用,零行为抽出为 applyConfigPatch(body)。
// 为什么抽:`steward_config_set`(§3.5「如意设置」行)必须经【同一个落盘函数】写入 —— 116h 的
// arbiterRefresh、Claude CLI settings 同步、agent roles 同步、MCP 同步都挂在这条路径上,管家走
// 另一条路就会静默漏掉它们(「改了上限要等下一条线程跑完才生效」正是这种漏的样子)。
// 入参 body = 用户/管家提交的 patch(未 normalize);返回 writeConfig 之后已 normalize 的 next。
// 路由层(13 的 POST /api/config)只剩 body 解析与错误翻译、掩码回包;13l 的 steward_config_set 同样调它。
// 架构还债批 2 B2:从 13-http-router.js 原样搬到这里(同名、同行为)。两个调用方都经 01 的 ConfigPatchHooks 调,
// 不直接引用本模块的符号 —— 本模块因此零入边、挂在唯一大 SCC 之外(见文件头)。
// Which model answers, as a save says it (plan 167): what has to be written besides the body. Claude Code is chosen by its name,
// 'claude-cli'; a page of an earlier version, or a script, says it with an empty value. A retired program is never chosen anew: such a
// save is refused as a whole. Values that a save only carries along, unchanged, say nothing.
function chosenModelIn(body, current) {
  const given = key => Object.hasOwn(body, key), changes = key => given(key) && body[key] !== current[key];
  // Where nobody uses Claude Code (13cc), an empty value alone says "none"; together with the kind of program it is that page again.
  const byProgram = given('activeProvider') && (body.activeProvider === 'claude-cli' || body.activeProvider === '' && (current.useClaudeCode !== false || given('agentCliType')));
  const program = given('agentCliType') ? body.agentCliType : current.agentCliType;
  if (!agentCliRetired(program)) return byProgram && (changes('activeProvider') || changes('agentCliType')) ? { activeProvider: 'claude-cli' } : {};
  if (byProgram && body.activeProvider === 'claude-cli' && !given('agentCliType')) return { agentCliType: AGENT_CLI_DEFAULT_TYPE };
  if (changes('agentCliType') || byProgram && changes('activeProvider')) throw agentCliRetiredError(program);
  return {};
}
// Claude Code is shown to who uses it (13cc). Chosen by its name, it is used. Put away, it is not what new threads begin with any more; an
// older thread that goes by it keeps it (its own route).
function settleClaudeCode(body, merged) {
  if (body.useClaudeCode !== false || body.activeProvider === 'claude-cli') { if (merged.activeProvider === 'claude-cli') merged.useClaudeCode = true; return; }
  if (merged.activeProvider === 'claude-cli') merged.activeProvider = '';
  if (isClaudeCodeRoute(merged.lastUsedEngineRoute)) merged.lastUsedEngineRoute = null;
}
// Nobody has chosen an engine for new threads yet: nothing in the settings, and no thread so far.
function firstProviderUntouched(current) {
  return current.useClaudeCode !== true && !current.activeProvider && current.lastUsedEngineRoute == null
    && !['activeProvider', 'agentCliType', 'model'].some(key => (current.configExplicitKeysV1 || []).includes(key));
}
// What new tasks begin with (02e newThreadChoice), after a save that may name a model. `background`: the row for work in the background (4.0).
//   somebody says 'last' or 'global'   nothing is fixed any more, and the route goes (01 settleNewThreadRoute); a route alone fixes them to it
//   the row for the background         new tasks go on as before. Where they went by it in part, because nobody has used a model yet or because their route
//                                      names a service without a model, that part is written down before it changes
//   any other choice of a model        is one for both, as in the old look: where new tasks are fixed to a model, they are fixed to this one now
function settleNewTaskModel(body, background, current, merged) {
  const given = key => Object.hasOwn(body, key);
  if (given('newThreadEngine') && body.newThreadEngine !== 'fixed') merged.newThreadRoute = null;
  else if (body.newThreadRoute) merged.newThreadEngine = 'fixed';
  const own = !given('newThreadEngine') && !given('newThreadRoute');
  if (background) {
    const by = unroutedThreadRoute(current);
    if (!own || by === null || current.newThreadEngine === 'global') return;
    const route = by || sessionEngineRouteFromConfig(current), service = (current.providers || []).find(p => p.id === route?.providerId);
    if (route) merged[current.newThreadEngine === 'fixed' ? 'newThreadRoute' : 'lastUsedEngineRoute'] = { ...route, model: route.model || service?.model || '' };
  } else if (['activeProvider', 'agentCliType', 'model'].some(given)) {
    // An explicit choice includes choosing the current one again. Its route is written in this same write: with two locks the save of a first service
    // could slip between the choice and what is remembered of it.
    const chosen = sessionEngineRouteFromConfig(normalizeConfig(merged).config);
    rememberLastUsedEngineRouteInConfig(merged, chosen);
    if (own && chosen && merged.newThreadEngine === 'fixed') merged.newThreadRoute = chosen;
  }
}
async function applyConfigPatch(rawBody, options = {}) {
  // 116-3 B1(会话/权限口径子审查):把全局默认权限切到「全自动」此前【没有服务端门】——
  // §8.6 那条二次确认只由界面出,任何别的调用方(脚本、117 壳、管家自己)一个 POST 就能把全局
  // 默认档改成 auto/bypass。13d 的 PATCH /api/sessions/:id 早就有这道门(同一张
  // PERMISSION_MODES_REQUIRING_CONFIRM、同一个 permission.confirm_required 错误码),这里补齐另一半。
  // `confirm` 是请求级信号不是配置键,判完就从 patch 里剥掉,绝不能跟着 merged 落进 config.json。
  const raw = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) ? rawBody : {};
  const confirmed = raw.confirm === true;
  const body = { ...raw };
  delete body.confirm;
  const background = body.backgroundOnly === true; delete body.backgroundOnly;   // 4.0: the row for work in the background; new tasks go on with what they use
  delete body.usedProviderIds;       // kept by 01 itself: an older window that sends all it has must not free an id
  delete body.providerConnections;   // how config.json holds providers[].connection (01w), not a setting of its own
  // Only the authenticated HTTP route can convey this request-only intent via options.
  delete body.selectFirstChatProvider;
  const first = body.addFirstProvider === true && Array.isArray(body.providers) && body.providers.length === 1 && sanitizeProvider(body.providers[0]);
  if (Object.hasOwn(body, 'addFirstProvider') && body.addFirstProvider !== false && (!stewardChatCapableProvider(first) || first.id !== body.providers[0].id)) {
    throw Object.assign(new Error('addFirstProvider requires one chat service'), { apiCode: 'config.first_provider_intent_invalid', statusCode: 400 });
  }
  delete body.addFirstProvider;
  // A one-time import can race a settings window. Check inside the same write
  // lock as the update, before restoring secrets or touching the saved list.
  const requireEmpty = body.requireEmptyProviders === true;
  delete body.requireEmptyProviders;
  // providerChange = { id, fields }:「只改这一家的这几个字段」(推理强度、默认模型、删模型行、加语音模型)。页面原来为此把手里的整张
  // providers 送回来,而那张表可能是旧的 —— 别的窗口刚加的一家会连同密钥一起没了;同一窗口接连改两下,后一下也会盖掉前一下。
  // 现在清单在下面的写锁里取现值来拼。只认这五个字段(都不是密钥、不是地址),它是请求级信号,不落盘。
  const change = body.providerChange && typeof body.providerChange === 'object' && !Array.isArray(body.providers) ? body.providerChange : null;
  delete body.providerChange;
  if (['privacyModeV1', 'privacyTechnicalV1', 'privacyRulesV1', 'privacyRuleOverridesV1', 'privacyPolicyRecoveryRequiredV1', 'credentialEncryptionV1'].some(key => Object.hasOwn(body, key))) {
    throw Object.assign(new Error('Use the dedicated privacy settings endpoint.'), { code: 'privacy.dedicated_settings_required', statusCode: 409 });
  }
  // 工作数据加密已撤下。设置补丁带有这个开关时一律拒绝。
  if (Object.hasOwn(body, 'workDataEncryptionV1')) {
    throw Object.assign(new Error('work-data encryption is changed by the local setup flow, not by a config patch.'), {
      code: 'work_data.encryption_requires_setup', apiCode: 'work_data.encryption_requires_setup', statusCode: 409,
    });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'permissionMode')) {
    const requested = body.permissionMode == null ? '' : String(body.permissionMode);
    if (PERMISSION_MODES_REQUIRING_CONFIRM.includes(requested) && !confirmed) {
      throw Object.assign(new Error('switching the global default to full-auto requires an explicit confirm:true (it can change files and run commands while you are away)'), {
        code: 'permission.confirm_required', statusCode: 409, permissionMode: requested,
      });
    }
  }
  // 4.0: how far the steward may go is set by the person alone, by the page's own request (by: 'you'): not by the steward, not by a button that he
  // offers ('you:steward'), nor by whoever does not say who it is.
  if (Object.hasOwn(body, 'stewardRightsV1')) {
    if (options.by !== 'you') throw Object.assign(new Error('how far the steward may go is changed by the person in the settings only'), { code: 'steward.forbidden', apiCode: 'steward.forbidden', statusCode: 403 });
    if (!STEWARD_RIGHTS_LEVELS.includes(body.stewardRightsV1)) throw Object.assign(new Error(`stewardRightsV1 must be one of ${STEWARD_RIGHTS_LEVELS.join(' / ')}`), { code: 'api.body_invalid', apiCode: 'api.body_invalid', statusCode: 400 });
  }
  // 117n-M2:整段「读 current -> merge -> 落盘」搬进 mutateConfig 的临界区。外部契约与顺序不变
  // (确认门仍在读之前、三路同步仍在写之后),变的只是这段临界区不再能被并发的另一次配置改动
  //  穿插 —— 此前 /api/config 与 storage/policy、agent-roles、连接器启停彼此吞字段。
  const looking = options.selectFirstChatProvider === true && MigrationHooks.claudeCodeSought?.();
  if (looking) await looking;   // Otherwise enter the write queue in request order.
  const by = options.by, patched = await mutateConfig(async (current) => {
    const refusal = options.stops?.(current);   // the steward (13l): may he still, by the settings as they are now? Nobody can change them before this one is stored.
    if (refusal) throw Object.assign(new Error('the person has changed what the steward may do'), { code: 'steward.stopped', statusCode: 409, refusal });
    // 设置回执的撤销与提议使用同一写锁比对现值，不能以锁外快照覆盖用户后来改的值。
    const expected = options.expected ? unmaskSecrets(options.expected, current) : null;
    const existing = current.providers || [];
    // Speech components put themselves into this list (04f, toolbox-…); they are no service of the person's.
    if (requireEmpty && existing.some(p => !String(p?.id || '').startsWith('toolbox-')) || first && existing.some(p => stewardChatCapableProvider(p) || p.id === first.id)
      || expected && Object.keys(expected).some(key => JSON.stringify(current[key]) !== JSON.stringify(expected[key]))) {
      throw Object.assign(new Error('settings changed since this receipt; read the current values before changing them again'), { code: 'config.conflict', apiCode: 'config.conflict', statusCode: 409 });
    }
    if (first) body.providers = [...existing, ...body.providers];
    const merged = { ...current, ...body, ...chosenModelIn(body, current), lastThreadEffort: current.lastThreadEffort }; settleClaudeCode(body, merged);
    if (typeof body.newLook === 'boolean' && body.newLook !== current.newLook) merged.newLookSince = '';   // a look was chosen: nobody has to be told how any more (js/look-note.js)
    // One role at a time; a level nobody knows changes nothing. `main` is the level a new thread begins with; it is also written when a thread gets another one, so it has its own place.
    if (Object.hasOwn(body, 'modelEfforts')) {
      const given = Object(body.modelEfforts); merged.modelEfforts = { ...current.modelEfforts, ...cleanModelEfforts(given) };
      if (given.main === '' || EffortLevels.ORDER.includes(given.main)) merged.lastThreadEffort = given.main || null;
    }
    if (Object(body.stewardAutoActions) === body.stewardAutoActions) merged.stewardAutoActions = { ...current.stewardAutoActions, ...body.stewardAutoActions };   // one switch at a time; a whole list says all of them
    if (body.stewardRightsV1 === 'free' && stewardRightsLevel(current) !== 'free' && !confirmed) {
      throw Object.assign(new Error('giving the steward a free hand requires an explicit confirm:true'), { code: 'permission.confirm_required', statusCode: 409, permissionMode: '' });
    }
    // Worked out here, whatever the request says about the list itself.
    merged.stewardRightsOffV1 = stewardSwitchesOff(body, current, stewardRightsLevel(merged));
    if (change) {
      const list = Array.isArray(current.providers) ? current.providers : [], id = String(change.id || ''), given = Object(change.fields);
      if (!list.some(p => p && p.id === id)) throw Object.assign(new Error('this provider is no longer in the settings; reload the page'), { code: 'config.conflict', statusCode: 409 });
      const fields = Object.fromEntries(['model', 'models', 'hiddenModels', 'reasoningEffort', 'effortChoices', 'asrProtocol'].filter(key => Object.hasOwn(given, key)).map(key => [key, given[key]]));
      // toolbox- 条目归自动发现所有,与下面整张保存同一条规矩:页面改不了它。
      if (!id.startsWith('toolbox-')) merged.providers = list.map(p => (p && p.id === id ? { ...p, ...fields } : p));
    }
    // F2 (安全·防掩码覆盖): if the payload carries providers[] or searchBackend, any apiKey still the mask
    // (`••••…`) means the UI round-tripped the masked value from GET /api/status — restore the real key
    // from the same-id provider (or on-disk searchBackend) before persisting, so a save never wipes the
    // stored key. unmaskSecrets covers BOTH secret sites in one pass (v0.9-S9).
    // 107-S0:modelsApiKey 也在 GET /api/status 里掩码下发了,设置页把掩码原样回传 —— 同一处还原,否则一次保存就把
    // 真密钥写成「••••末四位」。
    // 107-S0b:externalMcpServers 的 env／headers／args 也在 GET /api/status(与 steward_config_get)里掩码下发了 ——
    // 调用方原样回传时同一处按 id＋键名还原;不还原的话残留掩码会被 sanitize 那道闸清空,等于一次保存抹掉连接器密钥。
    // 107-S2(46 号文 §5 ⑦b M5):启动向量闸。掩码回传只有在「密钥会去的地址一个都没变」时才算
    // 「用户没动这个框」;地址变了(或压根没有同 id 那一条)就整份拒绝、零写入,并如实告诉用户要重填
    // 哪几条的密钥 —— 不静默把旧密钥贴到新端点上(那是 M5 的洞),也不静默清空(那是用户看不见的丢失)。
    // 判据在 05 的 maskedSecretConflicts;它与 unmaskSecrets 读的是【同一份 current】(都在这个临界区里),
    // 所以不存在「检查用的是旧快照、落盘用的是新快照」那一类竞态。
    if (Array.isArray(body.providers)) body.providers = providersAsGiven(body.providers, current);   // 3.4: parameters out of a new address; no `connection` = the saved one
    const conflicts = maskedSecretConflicts(body, current);
    if (conflicts.length) {
      throw Object.assign(new Error(maskedSecretConflictMessage(conflicts)), {
        code: 'config.masked_secret_vector_changed', statusCode: 409, conflicts,
      });
    }
    // 107-S2:modelsApiBase 也进这一组 —— 它自己可能带凭据(`?api_key=…`),下发时被 safeUrlForDisplay
    // 遮过,原样回传要对回真值;不写回的话一次保存就把它写成脱敏形(且 normalizeConfig 那道闸会清空它)。
    if ((body && Array.isArray(body.providers)) || (body && body.searchBackend && typeof body.searchBackend === 'object')
      || (body && typeof body.modelsApiKey === 'string') || (body && typeof body.modelsApiBase === 'string')
      || (body && Array.isArray(body.externalMcpServers)) || (body && typeof body.networkProxyUrl === 'string')) {
      const restored = unmaskSecrets(body, current);
      if (Array.isArray(body.providers)) merged.providers = restored.providers;
      // What cannot be sent as it was written is refused as a whole, with the line (01w ProviderConnectionCheck).
      const refusal = Array.isArray(body.providers) ? providerConnectionRefusal(restored.providers, current) : null;
      if (refusal) throw Object.assign(new Error(refusal.message), { code: refusal.code, statusCode: 400, params: refusal.params });
      if (body.searchBackend && typeof body.searchBackend === 'object') merged.searchBackend = restored.searchBackend;
      if (typeof body.modelsApiKey === 'string') merged.modelsApiKey = restored.modelsApiKey;
      if (typeof body.modelsApiBase === 'string') merged.modelsApiBase = restored.modelsApiBase;
      if (Array.isArray(body.externalMcpServers)) merged.externalMcpServers = restored.externalMcpServers;
      if (typeof body.networkProxyUrl === 'string') merged.networkProxyUrl = restored.networkProxyUrl;
    }
    // 2026-09-21(用户真机,日志 config_providers_shrunk lost:['toolbox-asr-shim']):`toolbox-` 前缀的服务商归自动发现所有 ——
    // 04f syncToolboxProviders 增删它们,走 mutateConfig 不经这里。设置页整份保存上传的是一份【草稿快照】:页面加载时播种,
    // 而 toolbox 组件要晚一两秒才起好、才把自己的条目写进配置;快照里没有它,一次保存就把它撤掉,normalizeConfig 随即把
    // 指着它的语音识别选择清空 —— 用户看到的是「本地语音识别突然没了、设置里也不见、再配也配不上」。所以来件里的
    // toolbox- 条目一律以【现值】为准:改不了、造不出、也撤不掉(现值有、来件没有的补回末尾,位置照 04f)。
    // 停用／卸载才是撤走它的正途,那条路(04f)不经过本函数。只在来件真带了 providers 时做,别的保存一字不动。
    if (Array.isArray(body.providers) && Array.isArray(merged.providers)) {
      const isToolbox = p => Boolean(p && typeof p === 'object' && String(p.id || '').startsWith('toolbox-'));
      const owned = (Array.isArray(current.providers) ? current.providers : []).filter(isToolbox);
      const foreign = merged.providers.filter(p => !isToolbox(p));
      if (owned.length || foreign.length !== merged.providers.length) merged.providers = [...foreign, ...owned];
    }
    // Saving the first service in Settings is a main-engine default intent only
    // while no earlier engine choice (or only that of a retired program) or usable chat service exists. Re-check the
    // actual current state here, not the browser's potentially stale snapshot.
    if (options.selectFirstChatProvider === true && Array.isArray(body.providers)
      && !['activeProvider', 'agentCliType', 'model'].some(key => Object.hasOwn(body, key))
      && (sessionModelState(current, null) === 'none' || firstProviderUntouched(current))) {
      const usableChatProviders = providers => (Array.isArray(providers) ? providers : []).map(sanitizeProvider).filter(provider => {
        if (!stewardChatCapableProvider(provider)) return false;
        try { const target = new URL(provider.baseUrl); return target.protocol === 'http:' || target.protocol === 'https:'; } catch { return false; }
      });
      const previous = usableChatProviders(current.providers), candidates = usableChatProviders(merged.providers);
      if (previous.length === 0 && candidates.length === 1) {
        // A default that was chosen by name stays (the last thread may have been one of the retired program): then only the threads follow.
        if (modelChoiceOf(current) === '' || firstProviderUntouched(current)) merged.activeProvider = candidates[0].id;
        // One committed selection: avoid an after-write history update racing
        // a later explicit choice. Existing thread routes remain untouched.
        rememberLastUsedEngineRouteInConfig(merged, sessionEngineRouteFromConfig({ ...merged, activeProvider: candidates[0].id, providers: candidates }));
      }
    }
    // Remember an explicitly-chosen model so it persists in the list even if the proxy later drops it.
    if (body && typeof body.model === 'string' && body.model && !(merged.knownModels || []).includes(body.model)) {
      merged.knownModels = [...(merged.knownModels || []), body.model];
    }
    // 2026-09-06 事故(用户的五个 Provider 连同密钥被一次整份保存写成 providers: [])后的服务端保险:
    // 现值有 Provider、来件要把它清成空数组时,先把当前 config 原样另存一份(config.json.bak-providers-
    // <时间戳>,与既有 config.json.bak-<日期> 同一目录同一命名族),并记一条审计事件。【不拦截】——
    // 逐个删除到最后一个也是合法的 [],这里只保证永远有得救。备份失败不阻塞写入。
    // 设置弹窗子审查追加：不只「清空」，任何【缩水】（现值里某个 id 在来件里没了）都先备份——用户以为在
    // 原有列表上加一条、实际把整份换成只剩一条，正是那种既不为空也没告警的丢法。
    if (Array.isArray(current.providers) && current.providers.length > 0 && Array.isArray(merged.providers)) {
      const nextIds = new Set(merged.providers.map(p => String((p && p.id) || '')));
      const lost = current.providers.map(p => String((p && p.id) || '')).filter(id => id && !nextIds.has(id));
      if (lost.length) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupName = `config.json.bak-providers-${stamp}`;
        try {
          const backupPath = path.join(path.dirname(paths.config), backupName);
          await fsp.copyFile(paths.config, backupPath);
          await fsp.chmod(backupPath, 0o600).catch(() => {});   // 安全走查 S11:备份里是真 apiKey,只给属主读写
        } catch { /* 备份失败不阻塞写入 */ }
        logEvent({ kind: merged.providers.length === 0 ? 'config_providers_cleared' : 'config_providers_shrunk', before: current.providers.length, after: merged.providers.length, lost, backup: backupName });
      }
    }
    settleNewTaskModel(body, background, current, merged);
    return { next: merged, value: current };
  }, { by });
  const next = patched.config;
  const current = patched.value; // 落盘前那一份(锁内读到的),下面的三路同步判「改没改」要用它
  // 133(用户 2026-09-21「切走了大模型就立刻从显存里卸掉」):整段识别的选择换了(换模型／换服务商／关掉)→ 04f 去打
  // 原来那个组件的 unload 路。fire-and-forget:保存的回包不等它;没登记 unload 路的组件只靠自己的空闲卸载。
  if (typeof ToolboxHooks.asrSelectionChanged === 'function') void ToolboxHooks.asrSelectionChanged(current, next).catch(() => {});
  // 116h(27 号文 §8.10「并发上限就地可调,改完立即生效,不需重启」):配置落盘后立刻唤醒线程仲裁器
  // 的队列 —— 仲裁器每次唤醒都重读配置(不缓存),但唤醒本身只由「入队/释放/插队」触发,没有这一行
  // 的话调大上限要等下一条线程跑完才生效。队列为空(含管家关着)时是无操作。
  if (typeof StewardHooks.arbiterRefresh === 'function') { try { StewardHooks.arbiterRefresh(); } catch { /* best-effort */ } }
  // 改到 Claude Code 的几项时异步重找一遍。这里只起头,回包之前才等它:在写锁之前或中途等,后发的保存会越过先发的。
  const reprobe = body && ['agentCliType', 'claudePath', 'useClaudeCode'].some(k => Object.hasOwn(body, k)) ? refreshAgentCliPaths() : null;
  // v1.4.3: keep ~/.claude/ in sync — settings.json + agent roles + MCP servers
  const claudeBack = next.useClaudeCode === true && current.useClaudeCode === false;   // from now on its own settings follow again
  if (body && (claudeBack || Object.prototype.hasOwnProperty.call(body, 'permissionMode') || Object.prototype.hasOwnProperty.call(body, 'model') || Object.prototype.hasOwnProperty.call(body, 'thinkingBudget') || Object.prototype.hasOwnProperty.call(body, 'appendSystemPrompt'))) {
    await syncClaudeCliSettings(next);
  }
  if (body && (claudeBack || Object.prototype.hasOwnProperty.call(body, 'agentRoleOverrides') || Object.prototype.hasOwnProperty.call(body, 'permissionMode'))) {
    await syncAgentRolesToClaude(next.defaultWorkspace || os.homedir(), next);
  }
  // The generated manifest belongs to startup and config writes. Viewing status must leave it untouched.
  if (['externalMcpServers', 'desktopMcp', 'mcpCommandMode', 'browserAutomation', 'enableMcpDropIn', 'allowCommandTools', 'allowDesktopTools'].some(
    key => Object.hasOwn(body, key) && JSON.stringify(current[key]) !== JSON.stringify(next[key]))) {
    await generateMcpConfig().catch(() => {});
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'externalMcpServers')) {
    // hunt2-mcp:设置页整份保存改了哪条连接器(改命令 / 停用 / 删除 / 新增同 id),就作废那条的活进程、在途启动与
    // 60s 失败冷却 —— 修前只有启停/删除路由会作废,在这里改好一个坏连接器,旧冷却期内照样「连不上」,删掉的进程也还活着。
    const mcpById = list => new Map((Array.isArray(list) ? list : []).filter(x => x && x.id).map(x => [x.id, JSON.stringify(x)]));
    const beforeMcp = mcpById(current && current.externalMcpServers);
    const afterMcp = mcpById(next && next.externalMcpServers);
    for (const id of new Set([...beforeMcp.keys(), ...afterMcp.keys()])) {
      if (beforeMcp.get(id) !== afterMcp.get(id)) invalidateMcpRuntime(id);
    }
    await connectorsToClis(next);
  } else if (claudeBack) void ensureDesktopMcpWarm(next).then(() => connectorsToClis(next)).catch(() => {});   // without holding up everything else while Python is looked for
  else if (body && ['allowCommandTools', 'allowDesktopTools'].some(k => Object.prototype.hasOwnProperty.call(body, k)
      && (current && current[k]) !== (next && next[k]))) {
    // 2026-10 能力总闸:两个开关一变,写给 CLI 的直挂 ACC 条目里的 ACC_HIDE_TOOLS(01 desktopMcpPolicyEnv)就过时了 —— 推一次
    // Claude 的用户级条目(只补缺的:Claude 不改已有的同名条目,如意的 Claude 线程靠启动参数,07 claudeSwitchedOffTools)。不等它,同上。
    void connectorsToClis(next);
  }
  await reprobe;
  return options.capture === true ? { config: next, previous: current } : next;
}

// 加载即登记:13 / 13l 只经这个键调(见 01 的 ConfigPatchHooks)。
ConfigPatchHooks.applyConfigPatch = applyConfigPatch;
