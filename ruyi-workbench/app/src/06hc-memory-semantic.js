// Both automatic and explicit recall use authenticated memory headers for Gemma admission.
// 152 Q1 的 32 条中性参照（与 dev-harness/semantic/admission-dev-corpus.cjs 的 anchors 逐字相同，独立准入协议登记过其摘要）。
// 自动纯语义补入用「查询对它们的平均余弦」作基准，补入项须明显高出这个基准（阈值见下面的 ADD_MARGIN）。
const MEMORY_SEMANTIC_REFERENCE_ANCHORS = Object.freeze(["A bookmark rests between two pages.","Clouds move slowly above the fields.","A small stone lies beside the path.","The wall clock faces the hallway.","Several chairs stand by the window.","The napkin is folded into a square.","A pencil leaves a mark on paper.","The curtains move in the breeze.","A spoon rests beside a bowl.","An envelope arrived this morning.","The floor tiles form a pattern.","The road crosses a narrow stream.","The shelf has three compartments.","The lake reflects the afternoon light.","A light coat hangs on the hook.","The handle is made of wood.","墙上的挂历翻到了新的一页。","桌上的玻璃瓶是透明的。","傍晚的天空渐渐变暗。","地上铺着一层落叶。","屋角摆着一盏台灯。","纸盒用棉线扎紧。","墙边有一把旧雨伞。","蓝色方块旁边有一个圆圈。","窗外能看到几棵树。","钟声响了两次。","水面倒映着白云。","小路通往远处的山坡。","柜门上有一只黄铜把手。","一排白色盘子整齐摆放。","瓷杯的边缘很光滑。","一块布盖在木箱上。"]);
const MemorySemanticRecall = (() => {
  function deferredRecall(status, method) {
    return ['loading','overloaded','timeout','partial','unavailable','truncated'].includes(status)
      ? { reason:status, method } : null;
  }
  // 非 ready 的 descriptor 归成重排回执的状态:停用 → disabled;失败/身份未知/正在停 → unavailable;其余(cold、loading、
  // warming、配置或模型切换后的空档)都是「还没好」→ loading。
  function descriptorStatus(descriptor) {
    const value = String(descriptor?.state || '');
    if (['disabled','shutdown'].includes(value)) return 'disabled';
    if (['failed','unknown','cleanup-failed','stopping','closing'].includes(value)) return 'unavailable';
    if (value === 'timeout') return 'timeout';
    return 'loading';
  }
  // 150 号文 S1:语义层的非守卫失败(运行时起不来、编解码契约等)退回关键词基线并标 unavailable;
  // 调用方的回验回调经 SemanticFailurePolicy.guard 包过,它抛的(撤权、stale、取消、privacy、work_data)照常上抛。
  // 单文件 vm 夹具里没有 00-boot 时整体保守:不包、不降级(行为同修前)。
  const failures = typeof SemanticFailurePolicy !== 'undefined' ? SemanticFailurePolicy : { guard: fn => fn, degradable: () => false };
  // 152 L1:发送前的自动召回从不无限等待。调用方给了期限就用它,没给就按默认软上限。
  const sendBudgetMs = () => typeof MEMORY_SEND_SEMANTIC_BUDGET_MS === 'number' ? MEMORY_SEND_SEMANTIC_BUDGET_MS : 400;
  const HEADER_SCOPE = 'memory-headers';
  // 152 文末（2026-12-01）：无人值守发送时的纯语义补入。开关 memoryAutoSemanticAdditionsV1，2026-12-01 维护者拍板默认开、显式 false 关闭；
  // 规则（153 号文）：本轮候选池（最多 128 条记忆头）里分数最高的一条才是候选；它要已准入（≥0.70）、不在本轮名单里（命中与规则补位都算）、
  //   高出「查询对 32 条中性参照的平均余弦」ADD_MARGIN、领先第二名 ADD_LEAD，并在可见文字里写有所问的那类内容。每轮至多补一条。
  // 参照向量与记忆头一样只在后台预编码；发送时只用缓存，缺了就不补（照旧只重排）并踢一次预编码。
  // 判据只住 01c；单文件 vm 夹具里没有 01c 时按关处理（与修前行为相同）。
  const automaticAdditions = config => typeof memoryAutoSemanticAdditionsEnabled === 'function' && memoryAutoSemanticAdditionsEnabled(config);
  const REFERENCE_SCOPE = 'memory-reference-anchors';
  // Send-time thresholds, chosen on freshly written development questions (docs/optimization-plan/153).
  // OTHER_LANGUAGE: the model scores an unrelated header about 0.03 higher when it is in the question's own language.
  // ADD_MARGIN: lead over the neutral reference. ADD_LEAD: lead over the next best header. KEEP_MARGIN: a keyword match
  // this far above the reference stays even when the text check finds no literal support.
  const OTHER_LANGUAGE = 0.02, ADD_MARGIN = 0.15, ADD_LEAD = 0.03, KEEP_MARGIN = 0.08;
  const hasHan = text => /\p{Script=Han}/u.test(text);
  const REFERENCE_IDENTITIES = MEMORY_SEMANTIC_REFERENCE_ANCHORS.map((_, index) => ['memory-reference-anchor-v1', index]);
  // 152 文末(2026-12-01 维护者拍板「长消息按长度另给预算」):发送预算 = 查询编码估计 + 其余步骤的固定开销,
  // 下限是上面的短消息预算(短消息行为不变),上限 MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS。估计拿不到时按短消息预算。
  // 记忆头准入与纯语义补入的参照打分都在同一个发送期限里(search 的 deadline),不另加时间。
  function lengthBudgetMs(estimateMs) {
    const floor = sendBudgetMs();
    const cap = Math.max(floor, typeof MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS === 'number' ? MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS : 1200);
    const overhead = typeof MEMORY_SEND_SEMANTIC_OVERHEAD_MS === 'number' ? MEMORY_SEND_SEMANTIC_OVERHEAD_MS : 150;
    return Number.isFinite(estimateMs) && estimateMs > 0 ? Math.min(cap, Math.max(floor, Math.ceil(overhead + estimateMs))) : floor;
  }
  function create(host) {
    function queryBudgetMs(query) {
      let estimate = NaN;
      try { if (typeof host.estimateQueryMs === 'function' && typeof query === 'string' && query) estimate = host.estimateQueryMs(query); } catch { estimate = NaN; }
      return lengthBudgetMs(estimate);
    }
    // 发送路径(06d)只给 sendStartedAt:预算在确定要跑语义层之后(开关、长度、库非空都过了)才按长度估计,
    // 计时仍从发送开始算。语义关闭的用户因此不会为估计而拉起运行时。显式给了 deadline 的调用方照旧。
    const sendDeadline = (context, query) => Number.isFinite(context?.deadline) ? context.deadline
      : (Number.isFinite(context?.sendStartedAt) ? context.sendStartedAt : Date.now()) + queryBudgetMs(query);
    const searchProgress = new Map();
    let progressGeneration = 0;
    function legacyPage(registry, offset) {
      const fragments = [];
      let end = offset, skipped = 0;
      for (;end < registry.length && end - offset < 64;end++) {
        const entry = registry[end];
        const text = host.searchText ? host.searchText(entry) : host.text(entry);
        if (typeof text !== 'string' || !text.length || text.length > 4096) { skipped++; continue; }
        const windows = [];
        for (let start = 0;start < text.length;) {
          let end = Math.min(text.length, start + 96);
          if (end < text.length && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--;
          windows.push({entry, start, end, text:text.slice(start,end)});
          if (end === text.length) break;
          start = end - 16;
          if (text.charCodeAt(start) >= 0xdc00 && text.charCodeAt(start) <= 0xdfff) start--;
        }
        if (fragments.length + windows.length > 128) break;
        fragments.push(...windows);
      }
      return { fragments, end, skipped };
    }
    // 150 号文 S16:一次显式检索不再只翻一页。带 progressKey 时在同一个调用期限(1 s,或调用方更早的 deadline)内连续翻页:
    // 上一页完整编码并完成准入(续页偏移前进)且余量足够(见下),才进下一页;任何一页没做完/超时/忙/不可用就停在那里,
    // 进度照旧记在 searchProgress 里,下一次同查询从断点续。check('start') 仍只在 search 入口一次;每一页各自走 beforeEncode 与 finish 回验。
    async function searchLegacy(registry, query, limit, context, lexical, result) {
      if (!context.progressKey) return searchLegacyPage(registry, query, limit, context, lexical, result);
      const deadline = Math.min(Date.now() + 1000, Number.isFinite(context.deadline) ? context.deadline : Infinity);
      const paged = { ...context, deadline };
      const offsetOf = () => searchProgress.get(context.progressKey)?.offset || 0;
      const callStart = Date.now();
      let began = callStart, out = await searchLegacyPage(registry, query, limit, paged, lexical, result), offset = offsetOf();
      for (let pages = 1; pages < Math.ceil(registry.length / 64) + 1; pages++) {
        const coverage = out.semantic.coverage, spent = Date.now() - began;
        // 复核 F4:续页要留足余量 —— 剩余至少是上一页实际耗时的 2 倍、且不少于整个调用期限的一半;否则停在这里下次续。
        // 冷页比热页慢得多,余量不够时硬撞共享期限会触发 06hb 的硬超时 → markFaulted → 冷却翻倍,连累自动召回。
        if (out.semantic.status !== 'partial' || coverage.canContinue !== true || deadline - Date.now() < Math.max(100, 2 * spent, (deadline - callStart) / 2)) break;
        began = Date.now();
        out = await searchLegacyPage(registry, query, limit, paged, lexical, result);
        // 进度按续页偏移量算(整页都是超长头时 examinedHeaders 不涨,但偏移照样前进)。
        if (offsetOf() <= offset) break;
        offset = offsetOf();
      }
      return out;
    }
    async function searchLegacyPage(registry, query, limit, context, lexical, result) {
      const key = context.progressKey, prior = key && searchProgress.get(key);
      const generation = progressGeneration;
      const offset = prior?.offset || 0;
      const {fragments, end, skipped} = legacyPage(registry, offset);
      // 150 号文 S2/S16:本页开始编码之前与打分之后,回验带上本页要编码的全部条目(不止最后返回的那几条),宿主逐文件 stat 复核;
      // 批与批之间的回验只比令牌(进程内写、增删改名、配置、选择/权限变化照样逐批拦住),不再每批重 stat 64 个文件。
      const encoding = [...new Set(fragments.map(row => row.entry))];
      // 复核 F2:每一批文档编码之前(06ha 的 resolveTexts 钩子,≤4 条)只 stat 这一批的文件;批间的 beforeEncode 只比令牌。
      const resolveTexts = async batch => { await context.check?.('finish', [...new Set(batch.map(n => fragments[n].entry))]); return batch.map(n => fragments[n].text); };
      const scored = fragments.length ? await host.score(query, fragments.map(row=>row.text), {
        scopeId:context.scopeId, signal:context.signal, deadline:context.deadline, deadlineMs:1000,
        maxEncodeDocuments:128, purpose:'search', resolveTexts, beforeEncode:()=>context.check?.('finish'),
        identities:fragments.map(row=>[host.key(row.entry),row.entry.memoryVersion||'',row.start,row.end]),
      }) : {status:'ready', scores:[], admission:prior?.policyId ? {policyId:prior.policyId, accepted:[]} : null, coverage:{cached:0,complete:true}, modelFingerprint:prior?.modelFingerprint};
      await context.check?.('finish', encoding);
      if(!['ready','partial','disabled','unavailable','loading','timeout','overloaded','truncated'].includes(scored?.status)) throw Error('memory_semantic.score_failed');
      const modelFingerprint = scored.modelFingerprint || prior?.modelFingerprint;
      const sameModel = scored.status !== 'disabled' && generation === progressGeneration && (!prior || prior.modelFingerprint === modelFingerprint);
      const admission = scored.admission;
      const admissionEvaluated = Array.isArray(admission?.accepted) && admission.accepted.length === fragments.length;
      const hits = new Map(sameModel ? prior?.hits : null);
      if (admissionEvaluated && sameModel && ['ready','partial'].includes(scored.status)) {
        fragments.forEach((row,index)=>{
          const score = scored.scores?.[index], key = host.key(row.entry);
          if (admission.accepted[index] !== true || !Number.isFinite(score) || score <= (hits.get(key) ?? -Infinity)) return;
          hits.set(key, score);
        });
      }
      const batchComplete = !fragments.length || admissionEvaluated && scored.coverage?.complete === true && ['ready','partial'].includes(scored.status);
      const nextOffset = sameModel ? (batchComplete ? end : offset) : 0;
      const unavailableHeaders = sameModel ? (prior?.skipped || 0) + (batchComplete ? skipped : 0) : 0;
      const encoded = sameModel ? (prior?.encoded || 0) + (scored.coverage?.cached || 0) : 0;
      const policyId = sameModel ? admission?.policyId || prior?.policyId : undefined;
      const complete = nextOffset === registry.length && unavailableHeaders === 0 && !!policyId;
      const eligible = new Map(registry.map(entry=>[host.key(entry),entry]));
      const lexicalKeys = new Set(lexical.filter(row=>row.shared>0).map(row=>host.key(row.entry)));
      const accepted = [...hits].filter(([key])=>eligible.has(key)&&!lexicalKeys.has(key)).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,128);
      if(key && searchProgress.get(key) === prior) {
        searchProgress.delete(key);
        if (sameModel && policyId && modelFingerprint) {
          searchProgress.set(key, {offset:nextOffset, hits:accepted, skipped:unavailableHeaders, encoded:batchComplete ? encoded : prior?.encoded||0, policyId, modelFingerprint});
          if (searchProgress.size > 32) searchProgress.delete(searchProgress.keys().next().value);
        }
      }
      const added = accepted.map(([id,semanticScore])=>({entry:eligible.get(id),shared:0,semanticOnly:true,semanticScore}));
      const addedKeys = new Set(accepted.map(([id])=>id));
      const status = scored.status !== 'ready' ? scored.status
        : fragments.length && !admissionEvaluated ? 'admission-unavailable'
          : key && !complete ? 'partial' : 'ready';
      const rows = [...lexical.filter(row=>row.shared>0),...added,...lexical.filter(row=>!row.shared&&!addedKeys.has(host.key(row.entry)))].slice(0,limit);
      return result(rows,status,{modelFingerprint,admissionPolicy:policyId,semanticOnlyMatches:rows.filter(row=>row.semanticOnly).length,
        coverage:{source:'memory-metadata',bodyIndexed:false,selection:key?'bounded-eligible-header-batches':'first-64-eligible-headers',headerLimit:64,fragmentLimit:128,
          candidateHeaders:registry.length,selectedHeaders:end-offset,fragments:fragments.length,omittedHeaders:registry.length-nextOffset+unavailableHeaders,
          examinedHeaders:nextOffset-unavailableHeaders,headerComplete:nextOffset===registry.length&&unavailableHeaders===0,
          encodedFragments:encoded,admissionEvaluated:admissionEvaluated||!!prior?.policyId,complete,
          ...(key && !complete && nextOffset<registry.length && scored.status!=='disabled' ? {canContinue:true,continuation:'repeat-same-query-and-scope'} : {})}});
    }
    // One resident worker serves all sessions. Reserve bounded queue time only for
    // overlapping sends. A caller-supplied absolute deadline always takes precedence.
    let activeSends = 0;
    function semanticQuery(text) {
      // Gemma refuses >512 tokens. Keep the full text for lexical recall and only
      // reorder existing matches when the semantic query is a head/tail excerpt.
      if (text.length <= 480) return text;
      const dense = (text.match(/[^\x00-\x7f]/g) || []).length;
      if (text.length <= 1500 && (text.length - dense) * .30 + dense * .95 <= 460) return text;
      const chars = Array.from(text);
      return (chars.slice(0, 168).join('') + '\n…\n' + chars.slice(-192).join('')).trim();
    }
    async function rank(registry, query, limit, config, context = {}) {
      const baseline = host.fallback(registry, query, limit, config);
      if (limit > 0 && typeof query === 'string' && query.trim() && registry.length && config?.semanticRetrievalV1 !== false && host.enabled(config)
          && typeof SemanticAdmissionRequest !== 'undefined' && typeof SemanticRuntimeTransportProof !== 'undefined'
          && SemanticRuntimeTransportProof.method() !== null) {
        const excerpt = semanticQuery(query);
        const queued = Math.max(activeSends++, (context.scanPressure || 0) - 1);
        try {
          if (queued && !Number.isFinite(context.deadline)) {
            const cap = typeof MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS === 'number' ? MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS : 1200;
            const start = Number.isFinite(context.sendStartedAt) ? context.sendStartedAt : Date.now();
            context = { ...context, deadline:start + Math.min(cap, queryBudgetMs(excerpt) + queued * 125) };
          }
          if (excerpt !== query) context = { ...context, fullQuery:query };
          return await search(registry, excerpt, limit, config, context, baseline);
        } finally { activeSends--; }
      }
      context = { ...context, check: failures.guard(context.check) };
      await context.check?.('start');
      const state = async status => {
        await context.check?.('finish');
        const deferred = deferredRecall(status, 'existing-recall');
        return { ...baseline, semantic: { status, mode: 'rerank-only', automaticCandidates: false, ...(deferred ? { fallback:deferred } : {}) } };
      };
      if (config?.semanticRetrievalV1 === false || !host.enabled(config)) return state('disabled');
      const lexical = new Set(host.lexical(registry, query).filter(row => row.shared > 0).map(row => host.key(row.entry)));
      const positions = [];
      baseline.entries.forEach((entry, index) => { const key = host.key(entry); if (lexical.has(key) && !baseline.fillKeys.has(key)) positions.push(index); });
      if (positions.length < 2) return state('not-needed');
      if (positions.length > 16) return state('budget');
      if (host.budgetSafe && !host.budgetSafe(baseline.entries, config)) return state('budget');
      // prepare joins startup for a short window. A ready worker can then finish
      // the whole rerank; terminal states retain their normal recovery path.
      if (typeof host.descriptor === 'function') {
        let descriptor = null;
        try { descriptor = host.descriptor(); } catch { descriptor = null; }
        // 拿不到 descriptor(宿主没装运行时端口)时不猜,照修前走 score,由 prepare 自己报状态。
        if (descriptor && descriptor.available !== true && descriptorStatus(descriptor) !== 'loading') {
          try { host.warm?.(); } catch { /* 预热只是提示,失败不影响本回合 */ }
          return state(descriptorStatus(descriptor));
        }
      }
      const selected = positions.map(index => baseline.entries[index]);
      // Headers only. This bounded prefix is a reranking hint, never a claim that
      // the memory body or the full metadata has been indexed or read.
      const texts = selected.map(entry => host.text(entry).slice(0, 96));
      let result;
      try {
        result = await host.score(query, texts, {
          scopeId: context.scopeId, signal: context.signal, waitForCompletion: true, maxEncodeDocuments: 16, deadline: sendDeadline(context, query),
          // 每批编码之前的回验带上这一批待编码条目,宿主逐文件 stat 复核;批间 beforeEncode 只比令牌,末尾披露前再按披露集合 stat(150 号文 S2)。
          identities: selected.map(entry => [host.key(entry), entry.memoryVersion || '']), purpose: 'rerank', beforeEncode: () => context.check?.('finish'),
          // 复核 F2:每一批编码之前只 stat 这一批(≤4 条)的文件。
          resolveTexts: async batch => { await context.check?.('finish', batch.map(n => selected[n])); return batch.map(n => texts[n]); },
        });
        if (!['ready', 'partial', 'disabled', 'unavailable', 'loading', 'timeout', 'overloaded', 'truncated'].includes(result?.status)) throw Error('memory_semantic.score_failed');
      } catch (error) {
        if (!failures.degradable(error, context.signal)) throw error;
        return state('unavailable');
      }
      if (result.status !== 'ready' || result.scores?.length !== selected.length || !result.scores.every(Number.isFinite)) return state(result.status);
      await context.check?.('finish');
      const ordered = selected.map((entry, index) => ({ entry, score: result.scores[index], index })).sort((a, b) => b.score - a.score || a.index - b.index);
      const entries = baseline.entries.slice();
      positions.forEach((position, index) => { entries[position] = ordered[index].entry; });
      return { entries, baselineEntries: baseline.entries, rankingKeys: selected.map(entry => host.key(entry)), fillKeys: baseline.fillKeys,
        semantic: { status: 'reranked', mode: 'rerank-only', automaticCandidates: false, modelFingerprint: result.modelFingerprint, candidateCount: selected.length } };
    }
    // 152 L2:发送时召回、显式检索与后台预编码共用同一份记忆头挑选与窗口编码身份,预编码出的向量正好是之后请求要查的那一行。
    // 编码身份只含记忆键、版本、原文摘要与窗口坐标,与会话无关;文档向量落在共享的 HEADER_SCOPE 缓存里。
    function headerSelection(registry, automatic) {
      const fragmentLimit = automatic ? 512 : 128, charLimit = automatic ? 65536 : 16384, fragments = [], selected = [];
      let omittedHeaders = 0, fragmentChars = 0;
      for (const entry of registry.slice(0, 128)) {
        const initialFragments = fragments.length, initialChars = fragmentChars;
        const text = host.searchText ? host.searchText(entry) : host.text(entry); if (typeof text !== 'string' || text.length > 4096) continue;
        let complete = true;
        for (let start = 0; start < text.length;) {
          let end = Math.min(text.length, start + 96); if (end < text.length && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--;
          if (fragments.length >= fragmentLimit || fragmentChars + end - start > charLimit) { complete = false; break; }
          fragments.push({ entry, start, end, text: text.slice(start, end) }); fragmentChars += end - start;
          if (end === text.length) break; start = end - 16; if (text.charCodeAt(start) >= 0xdc00 && text.charCodeAt(start) <= 0xdfff) start--;
        }
        if (automatic && !complete) { fragments.length = initialFragments; fragmentChars = initialChars; break; }
        selected.push(entry);
        if (!complete) omittedHeaders++;
      }
      omittedHeaders += registry.length - selected.length;
      return { fragments, selected, omittedHeaders, fragmentLimit };
    }
    function headerRequest(selected, query, scopeId, maxRows) {
      const request = SemanticAdmissionRequest.create({ query, scopeId, explicitMemory: true, identify: SemanticRetrieval.structuredIds,
        normalize: text => text.normalize('NFKC').toLowerCase(), terms: retrievalTerms, maxRows }), fields = new Map(), owners = new Map();
      try {
        for (const entry of selected) {
          const text = host.searchText ? host.searchText(entry) : host.text(entry); if (typeof text !== 'string' || text.length > 4096) continue;
          const key = host.key(entry), revision = String(entry.memoryVersion || '');
          const identity = { sourceId: JSON.stringify([scopeId, key]), field: 'memory.metadata', revision, epoch: scopeId, sourceRevision: crypto.createHash('sha256').update(text).digest('hex') };
          const field = request.addField({ identity, text }, { kind: 'raw-metadata-v1', order: [key],
            identityForWindow: window => ['memory-header-v1', key, revision, window.sourceRevision, window.start, window.end] });
          fields.set(key, field); owners.set(identity.sourceId, entry);
        }
      } catch (error) { request.dispose(); throw error; }
      return { request, fields, owners, entriesByField: new Map(selected.map(entry => [fields.get(host.key(entry)), entry])) };
    }
    const headerOwners = (request, input, entriesByField) => input.docs.map((_, n) => { const entry = entriesByField.get(request.fieldAt(n)); return entry ? host.key(entry) : null; });
    function kickPrewarm(context, registry) { try { if (typeof host.prewarm === 'function' && typeof context?.cwd === 'string') host.prewarm(context.cwd, registry); } catch { /* 预编码只是提示 */ } }
    // 152 L2:只编码不打分。与 search() 相同的挑选与编码身份;每一条编码之前 options.check 回验这一条的来源。
    async function prime(registry, options = {}) {
      const useGemma = typeof SemanticAdmissionRequest !== 'undefined' && typeof SemanticRuntimeTransportProof !== 'undefined' && SemanticRuntimeTransportProof.method() !== null;
      if (typeof host.prime !== 'function' || !useGemma) return { status: 'unavailable', total: 0, cached: 0, encoded: 0 };
      const { selected, fragmentLimit } = headerSelection(registry, true);
      if (!selected.length) return { status: 'ready', total: 0, cached: 0, encoded: 0 };
      const { request, entriesByField } = headerRequest(selected, 'memory header prewarm', HEADER_SCOPE, fragmentLimit);
      try {
        const input = request.inputs();
        let sources = [];
        return await host.prime(input.docs, { documentScopeId: HEADER_SCOPE, identities: input.identities, owners: headerOwners(request, input, entriesByField),
          signal: options.signal, deadline: options.deadline, maxEncodeDocuments: fragmentLimit, gapMs: options.gapMs, batchSize: options.batchSize,
          resolveTexts: async batch => { sources = batch.map(n => entriesByField.get(request.fieldAt(n))); await options.check?.(sources); return batch.map(n => input.docs[n]); },
          beforeEncode: () => options.check?.(sources) });
      } finally { request.dispose(); }
    }
    // 查询对 32 条中性参照的平均余弦。参照向量只取缓存（maxEncodeDocuments:0），查询向量本轮刚编过、按 scopeId 命中缓存。
    // 返回 {reference} 或 {status}：partial = 参照向量不在缓存（调用方踢预编码）；timeout/loading/unavailable 等照实上报，不补。
    // 回验类失败照常上抛。
    async function referenceScore(query, scopeId, deadline, context) {
      let scored;
      try {
        scored = await host.score(query, MEMORY_SEMANTIC_REFERENCE_ANCHORS, { scopeId, documentScopeId: REFERENCE_SCOPE, identities: REFERENCE_IDENTITIES,
          signal: context.signal, deadline, maxEncodeDocuments: 0, purpose: 'rerank', waitForCompletion: true,
          beforeEncode: () => context.check?.('finish') });
      } catch (error) { if (!failures.degradable(error, context.signal)) throw error; return { status: 'unavailable' }; }
      if (scored?.status !== 'ready' || !Array.isArray(scored.scores) || scored.scores.length !== MEMORY_SEMANTIC_REFERENCE_ANCHORS.length
        || !scored.scores.every(Number.isFinite)) return { status: scored?.status === 'ready' ? 'partial' : String(scored?.status || 'unavailable') };
      return { reference: scored.scores.reduce((sum, value) => sum + value, 0) / scored.scores.length };
    }
    // 参照文本是固定常量，不涉及任何用户来源，预编码不需要来源回验。
    async function primeReference(options = {}) {
      const useGemma = typeof SemanticAdmissionRequest !== 'undefined' && typeof SemanticRuntimeTransportProof !== 'undefined' && SemanticRuntimeTransportProof.method() !== null;
      if (typeof host.prime !== 'function' || !useGemma) return { status: 'unavailable', total: 0, cached: 0, encoded: 0 };
      return host.prime(MEMORY_SEMANTIC_REFERENCE_ANCHORS, { documentScopeId: REFERENCE_SCOPE, identities: REFERENCE_IDENTITIES,
        signal: options.signal, deadline: options.deadline, maxEncodeDocuments: MEMORY_SEMANTIC_REFERENCE_ANCHORS.length, gapMs: options.gapMs, batchSize: options.batchSize });
    }
    // addition：本轮通过参照核验的那一条（至多一条），没有则为 null —— 此时结果与只重排完全相同。
    function mergeAutomatic(baseline, addition, scoreOf, limit) {
      const matches = baseline.entries.filter(entry => !baseline.fillKeys.has(host.key(entry)));
      // A new semantic row may occupy an empty slot or replace a zero-hit fill.
      // Genuine baseline matches retain their slots regardless of cosine score.
      const additions = addition && matches.length < limit ? [addition] : [];
      const addedKeys = new Set(additions.map(host.key));
      const fills = baseline.entries.filter(entry => baseline.fillKeys.has(host.key(entry)) && !addedKeys.has(host.key(entry)));
      const candidates = [...matches,...additions];
      const entries = [...candidates.slice().sort((a,b)=>scoreOf(b)-scoreOf(a)), ...fills].slice(0,limit);
      const retained = new Set(entries.map(host.key));
      return {entries, baselineEntries:[...candidates,...fills].filter(entry=>retained.has(host.key(entry))),
        rankingKeys:candidates.filter(entry=>retained.has(host.key(entry))).map(host.key), fillKeys:new Set(fills.map(host.key)),
        semanticOnlyMatches:entries.filter(entry=>addedKeys.has(host.key(entry))).length};
    }
    async function search(registry, query, limit, config, context = {}, automaticBaseline = null) {
      context = { ...context, check: failures.guard(context.check) };
      // The full-library lexical pass already ran in host.fallback. Only the
      // selected header pool participates in semantic evidence verification.
      const lexical=host.lexical(automaticBaseline ? registry.slice(0, 128) : registry,context.fullQuery || query),baseline=lexical.slice(0,limit);
      const additionsOn = !!automaticBaseline && !context.fullQuery && automaticAdditions(config);
      const result=(rows,status,extra={})=>{
        if (automaticBaseline) {
          const fallback = deferredRecall(status, 'existing-recall');
          return { ...automaticBaseline, semantic: {status, mode:additionsOn?'hybrid-header-search':'rerank-only', automaticCandidates:additionsOn,
            semanticOnlyMatches:0, ...extra, ...(fallback ? {fallback} : {})} };
        }
        const deferred = deferredRecall(status, rows.some(row=>row.semanticOnly) ? 'keywords-and-admitted-semantic' : 'keywords');
        return {entries:rows.map(row=>row.entry),matched:rows.filter(row=>row.shared>0||row.semanticOnly).map(row=>row.entry),
        matches:new Map(rows.map(row=>[host.key(row.entry),{kind:row.semanticOnly?'semantic':row.shared>0?'lexical':'rule-fill',...(row.shared>0?{lexicalScore:row.score}:{}),...(Number.isFinite(row.semanticScore)?{semanticScore:row.semanticScore}:{})}])),
        semantic:{status,mode:'explicit-header-search',automaticCandidates:false,scoreKind:'cosine',answerability:'not-assessed',...(deferred ? { fallback:deferred } : {}),...extra}};
      };
      const fallback=async status=>{await context.check?.('finish');return result(baseline,status);};
      await context.check?.('start');
      if(config?.semanticRetrievalV1===false||!host.enabled(config))return fallback('disabled');
      if(!query||query.length>(automaticBaseline?8192:256)||!registry.length)return fallback('not-needed');
      const useGemma=typeof SemanticAdmissionRequest!=='undefined'&&typeof SemanticRuntimeTransportProof!=='undefined'&&SemanticRuntimeTransportProof.method()!==null;
      if(!useGemma){
        try{return await searchLegacy(registry,query,limit,context,lexical,result);}
        catch(error){if(!failures.degradable(error,context.signal))throw error;return fallback('unavailable');}
      }
      // Full selected metadata is split before encoding; neither memory bodies
      // nor text-bearing identities enter this path. Coverage is explicit.
      const {fragments,selected,omittedHeaders,fragmentLimit}=headerSelection(registry,!!automaticBaseline);
      const coverage={source:'memory-metadata',bodyIndexed:false,selection:'first-128-eligible-headers',headerLimit:128,fragmentLimit,
        candidateHeaders:registry.length,selectedHeaders:selected.length,fragments:fragments.length,omittedHeaders,headerComplete:omittedHeaders===0,
        encodedFragments:0,admissionEvaluated:false,complete:false};
      if(!fragments.length){await context.check?.('finish');return result(baseline,'budget',{coverage});}
      {
        const deadline=automaticBaseline ? sendDeadline(context, query) : Math.min(Date.now()+1000,Number.isFinite(context.deadline)?context.deadline:Infinity),scopeId=context.scopeId,{request,fields,owners,entriesByField}=headerRequest(selected,query,scopeId,fragmentLimit);
        try{
          const input=request.inputs();let scored;
          const checkSources = () => context.check?.('finish', automaticBaseline ? undefined : selected);
          let encodingSources;
          const resolveBatch = async batch => {
            encodingSources = batch.map(index => entriesByField.get(request.fieldAt(index)));
            await context.check?.('finish', encodingSources);
            return batch.map(index => input.docs[index]);
          };
          try {
            scored = await host.score(query, input.docs, {
              scopeId, documentScopeId:HEADER_SCOPE, owners:headerOwners(request,input,entriesByField), signal:context.signal, deadline, maxEncodeDocuments:automaticBaseline?0:128, identities:input.identities,
              policyContext:input.policyContext, purpose:'search',
              beforeEncode:()=>context.check?.('finish', automaticBaseline ? encodingSources : selected),
              ...(automaticBaseline ? {resolveTexts:resolveBatch, waitForCompletion:true} : {}),
            });
          } catch (error) {
            if (!failures.degradable(error,context.signal)) throw error;
            await context.check?.('finish'); return result(baseline,'unavailable',{coverage});
          }
          await context.check?.('finish');
          if (automaticBaseline && scored.status !== 'ready') { kickPrewarm(context, selected); return fallback(scored.status); }
          // 模型打不了分(没装、在加载、超时、忙):关键词结果一条不少(128 条以外的也在),状态照实说。
          if (!['ready','partial'].includes(scored.status)) return result(baseline, scored.status, {coverage});
          const known=SemanticRetrieval.hasScoreEvidence(scored);
          if (!known && ['ready','partial'].includes(scored.status) && scored.modelFingerprint===SemanticAdmissionRequest.CONTRACT.modelFingerprint)
            throw Error('semantic.score_evidence_invalid');
          // Send-time selection stops at the last whole header that fits. Explicit
          // searches retain their full-registry completeness contract.
          function readHeader(snapshot) {
            const entry = owners.get(snapshot.identity.sourceId);
            return entry ? {identity:snapshot.identity, text:host.searchText ? host.searchText(entry) : host.text(entry)} : null;
          }
          const decision = await request.evaluate(known ? scored : null, {
            poolComplete:(!!automaticBaseline || coverage.headerComplete) && !input.truncated,
            lexicalFields:lexical.filter(row=>row.shared>0 && fields.has(host.key(row.entry))).map(row=>fields.get(host.key(row.entry))),
            deadline, signal:context.signal, beforeVerify:checkSources,
            // 自动发送一律整批回验（开不开纯语义补入都一样）：准入首尾两个边界各对全部候选记忆头做一次完整回验，
            // 中间的字段选择是同步的；补入项与其它待披露条目一起，在披露前还会再逐文件复核一次（06d revalidateMemorySemantic）。
            // 152 文末竞态组（dev-harness/memory-auto-semantic-additions.e2e.js）在补入打开时对逐字段与整批两种回验给出相同结论。
            ...(automaticBaseline && typeof context.check === 'function' ? {
              verifyBatch: async snapshots => {
                await context.check('finish', selected);
                return snapshots.map(readHeader);
              }
            } : {}),
            verifyField:async snapshot => {
              const entry=owners.get(snapshot.identity.sourceId);
              await context.check?.('finish',automaticBaseline && entry ? [entry] : selected);
              return readHeader(snapshot);
            },
          });
          const d = request.read();
          const kept=lexical.filter(row=>row.shared>0&&d.weakAccepted.get(fields.get(host.key(row.entry)))!==false),lexicalKeys=new Set(kept.map(row=>host.key(row.entry))),bestByKey=new Map();
          for(let n=0;n<d.semanticAccepted.length;n++){
            if(d.semanticAccepted[n]!==true)continue;
            const field=request.fieldAt(n);
            const entry=entriesByField.get(field);
            if(!entry)continue;
            const key=host.key(entry),score=scored.scores[n];
            if((automaticBaseline || !lexicalKeys.has(key))&&(!bestByKey.has(key)||score>bestByKey.get(key).semanticScore))
              bestByKey.set(key,{entry,shared:0,semanticOnly:true,semanticScore:score});
          }
          if (automaticBaseline) {
            if (!known || !decision.complete) { kickPrewarm(context, selected); return fallback('partial'); }
            const scores = new Map();
            for (let n=0; n<input.docs.length; n++) {
              const field=request.fieldAt(n), score=scored.scores[n];
              if (Number.isFinite(score)) scores.set(field,Math.max(scores.get(field) ?? -Infinity,score));
            }
            // 纯语义补入（开关打开时）：只考虑整个候选池里的第一名，量到参照分数后再决定补不补。
            let addition = null, additionStatus = additionsOn ? 'none' : undefined;
            const scoreOf = entry=>scores.get(fields.get(host.key(entry))) ?? -2;
            let merged;
            const supports = additionsOn && SemanticRetrieval.windowPolicy.automaticMemoryEvidence(query);
            const evidenceFor = entry => {
              const description = host.searchText?.(entry, 'description');
              return typeof description === 'string' ? supports({id:entry.id, name:entry.name, description}) : null;
            };
            const queryHan = hasHan(query);
            const fairScore = entry => scoreOf(entry)
              + (hasHan(host.searchText ? host.searchText(entry) : host.text(entry)) === queryHan ? 0 : OTHER_LANGUAGE);
            const ranked = additionsOn ? selected.map(entry => ({entry, key:host.key(entry), score:fairScore(entry)}))
              .sort((a,b) => b.score - a.score || a.key.localeCompare(b.key)) : [];
            const listed = new Set(automaticBaseline.entries.map(host.key));
            const outdatedBy = (row, others) => context.outdatedBy?.(row.entry, others) === true;
            const addable = row => bestByKey.has(row.key) && !listed.has(row.key);
            // Only the single best header may be added, and only if it was admitted and is not in this turn's list.
            // An outdated version gives way to its admitted or listed successor, and is no competition for it.
            // If its successor is in use but was not admitted, nothing is added.
            const nominate = baseline => {
              const pool = ranked.slice();
              let status = 'none';
              while (pool.length) {
                const [top, ...rest] = pool;
                if (outdatedBy(top, [...baseline.entries, ...rest.filter(addable).map(row => row.entry)])) {
                  if (addable(top)) status = 'superseded';
                  pool.shift(); continue;
                }
                if (!addable(top)) break;
                if (outdatedBy(top, registry)) { status = 'superseded'; break; }
                const present = [top.entry, ...baseline.entries];
                const rival = rest.find(row => top.score - row.score >= ADD_LEAD || !outdatedBy(row, present));
                return {top, status, clearLead:!rival || top.score - rival.score >= ADD_LEAD};
              }
              return {top:null, status};
            };
            let nominee = nominate(automaticBaseline);
            additionStatus = additionsOn ? nominee.status : undefined;
            // Short questions also re-check incidental keyword matches. Rules, exact IDs and
            // unscored entries keep the original policy.
            const unsupported = additionsOn && query.length <= 256 && /[?？]\s*$/.test(query)
              ? automaticBaseline.entries.filter(entry => ['reference','lesson'].includes(entry.type) && scoreOf(entry) !== -2 && !query.includes(entry.id)
                && (d.weakAccepted.get(fields.get(host.key(entry))) === false || evidenceFor(entry) === false)) : [];
            let verifiedBaseline = automaticBaseline;
            if (nominee.top || unsupported.length) {
              const { reference, status: referenceStatus } = await referenceScore(query, scopeId, deadline, context);
              if (!Number.isFinite(reference)) {
                // partial = 参照向量不在缓存。超时与加载中时 06ha 在看缓存之前就返回了，分不清缓存在不在，也踢一次：
                // 否则运行中途才打开开关、而每次发送都在参照这一步用完预算时，参照向量会一直编不上。已缓存时预编码不做任何编码。
                // 量不到参照就什么都不动：不补，也不去掉关键词命中。
                if (nominee.top) additionStatus = referenceStatus === 'partial' ? 'reference-unavailable' : 'reference-' + referenceStatus;
                if (['partial', 'timeout', 'loading'].includes(referenceStatus)) kickPrewarm(context, selected);
              } else {
                const dropped = new Set(unsupported.filter(entry => fairScore(entry) - reference < KEEP_MARGIN).map(host.key));
                if (dropped.size) {
                  verifiedBaseline = {...automaticBaseline, entries:automaticBaseline.entries.filter(entry => !dropped.has(host.key(entry)))};
                  // Without the dropped matches another header may be the best one.
                  nominee = nominate(verifiedBaseline); additionStatus = nominee.status;
                }
                const {top} = nominee;
                if (top) {
                  if (top.score - reference < ADD_MARGIN) additionStatus = 'below-reference-margin';
                  else if (!nominee.clearLead) additionStatus = 'no-clear-lead';
                  else if (!evidenceFor(top.entry)) additionStatus = 'missing-fact-evidence';
                  else {
                    const proposed = mergeAutomatic(verifiedBaseline, top.entry, scoreOf, limit);
                    const relation = proposed.semanticOnlyMatches && context.additionRelationStatus?.(verifiedBaseline, proposed, top.entry);
                    if (relation) additionStatus = relation;
                    else { addition = top.entry; additionStatus = 'added'; merged = proposed; }
                  }
                }
              }
            }
            await context.check?.('finish'); request.read();
            merged ??= mergeAutomatic(verifiedBaseline, null, scoreOf, limit);
            const fits = selection => !host.budgetSafe || host.budgetSafe(selection.entries, config,
              context.ruleFillsStayLast?.(selection.rankingKeys) ? selection.rankingKeys.length : selection.entries.length);
            if (!fits(merged)) {
              // 补入项让记忆段超出预算时只放弃这一条，保留重排；不补也超预算才整轮退回基线。
              if (addition) {
                merged = mergeAutomatic(verifiedBaseline, null, scoreOf, limit); addition = null; additionStatus = 'budget';
              }
              if (!fits(merged)) {
                // A dense match set (up to 64 by default) may fail the worst-case
                // relation label budget. Only permute rows guaranteed to fit, keep
                // the original membership, supersession order and tail unchanged.
                const rows = automaticBaseline.entries;
                let lo = 0, hi = rows.length;
                while (lo < hi) {
                  const n = Math.ceil((lo + hi) / 2);
                  if (host.budgetSafe(rows, config, n)) lo = n;
                  else hi = n - 1;
                }
                const prefix = rows.slice(0, lo).filter(e => !automaticBaseline.fillKeys.has(host.key(e)) && scoreOf(e) !== -2);
                const rankingKeys = prefix.map(host.key);
                if (prefix.length < 2 || !context.ruleFillsStayLast?.(rankingKeys)) return fallback('budget');
                const sorted = prefix.slice().sort((a,b) => scoreOf(b) - scoreOf(a));
                const included = new Set(prefix);
                let index = 0;
                merged = { ...automaticBaseline, baselineEntries:rows, rankingKeys, semanticOnlyMatches:0,
                  entries:rows.map(e => included.has(e) ? sorted[index++] : e), budgetLimited:true };
              }
            }
            return { ...merged, semantic:{status:'reranked',mode:additionsOn?'hybrid-header-search':'rerank-only',automaticCandidates:additionsOn,
              modelFingerprint:scored.modelFingerprint,admissionPolicy:decision.policyId,candidateCount:merged.rankingKeys.length,
              ...(context.fullQuery ? {queryExcerpt:true} : {}), ...(merged.budgetLimited ? {budgetLimited:true} : {}),
              // A full list of genuine baseline matches has no room for the addition.
              semanticOnlyMatches:merged.semanticOnlyMatches,...(additionsOn ? {semanticAddition:{status:additionStatus === 'added' && !merged.semanticOnlyMatches ? 'cut-by-limit' : additionStatus,policy:'memory-auto-top1-reference015-lead003-v7'}} : {}),
              coverage:{...coverage,encodedFragments:scored.coverage.cached,
              admissionEvaluated:true,complete:decision.complete&&coverage.headerComplete}} };
          }
          const added=[...bestByKey.values()].sort((a,b)=>b.semanticScore-a.semanticScore||host.key(a.entry).localeCompare(host.key(b.entry)));const addedKeys=new Set(added.map(row=>host.key(row.entry))),rows=[...kept,...added,...lexical.filter(row=>!row.shared&&!addedKeys.has(host.key(row.entry)))].slice(0,limit);
          await context.check?.('finish');request.read();return result(rows,decision.complete?'ready':'partial',{modelFingerprint:scored.modelFingerprint,admissionPolicy:decision.policyId,semanticOnlyMatches:rows.filter(row=>row.semanticOnly).length,coverage:{...coverage,encodedFragments:scored.coverage?.cached||0,admissionEvaluated:true,complete:decision.complete}});
        }finally{request.dispose();}
      }
    }
    return Object.freeze({ rank, search, prime, primeReference, sendBudgetMs: queryBudgetMs, clear:()=>{progressGeneration++;searchProgress.clear();} });
  }
  return Object.freeze({ create });
})();

let memorySemanticRetrieval = null;
const memorySemanticRecall = MemorySemanticRecall.create({
  fallback: (registry, query, limit, config) => rankMemoriesForRecallDetailed(registry, query, limit, config),
  lexical: (registry, query) => rankRelevantMemoriesScored(registry, query),
  enabled: config => memoryVectorRecallEnabled(config),
  budgetSafe: (entries, config, requiredCount) => memorySemanticBudgetSafe(entries, config, requiredCount),
  key: entry => memoryRetrievalKey(entry), text: entry => memoryRetrievalText(entry),
  searchText: (entry, field) => memoryExplicitRetrievalText(entry, field),
  descriptor:()=>typeof SemanticRuntimeHooks.descriptor === 'function' ? SemanticRuntimeHooks.descriptor() : null,
  // Retry a failed worker through its existing cooldown.
  warm:()=>{ if (typeof SemanticRuntimeHooks.prewarm !== 'function') return; const task = SemanticRuntimeHooks.prewarm(); if (task && typeof task.catch === 'function') task.catch(() => {}); },
  // 152 文末:按长度给发送预算时的查询编码估计(常驻编码器按回包学到的固定 + 每 token 耗时)。
  estimateQueryMs: query => typeof SemanticRuntimeHooks.estimateEncodingBudget === 'function' ? SemanticRuntimeHooks.estimateEncodingBudget('query', 1, [query]) : NaN,
  score: (query, texts, options) => memoryRetrievalScorer().score(query, texts, options),
  prime: (docs, options) => memoryRetrievalScorer().prime(docs, options),
  prewarm: (cwd, entries) => memoryHeaderPrewarm.schedule(cwd, entries),
});
function memoryRetrievalScorer() {
  if (!memorySemanticRetrieval) {
    memorySemanticRetrieval = SemanticRetrieval.create(SemanticRuntimeHooks);
    SemanticRuntimeHooks.registerCache?.(memorySemanticRecall.clear);
  }
  return memorySemanticRetrieval;
}
// 152 L2:记忆头向量的后台预编码。发送时召回因向量没齐而退回关键词基线时被踢一下;按项目单飞,
// 忙就稍后再来(后台优先级、不在 worker 租约上排队)。每编一条之前核对库与配置没变,变了就按新库重来。
// 只把向量放进进程内缓存(与请求内编码同一行),不打分、不披露;语义关闭或库读不出(含工作数据锁定)时收工。
const memoryHeaderPrewarm = (() => {
  // Opening a project normally precedes the first send. Coalesce session refreshes
  // per project. Real misses and writes bypass this hint throttle.
  const opened = new Map();
  function open(session) {
    const cwd = session?.cwd;
    if (!cwd || typeof cwd !== 'string' || session.memoriesExplicit === true || session.kind === 'steward'
        || SemanticRuntimeTransportProof.method() === null) return;
    const key = memoryProjectKey(cwd), now = Date.now();
    if (running.has(key) || now - (opened.get(key) || 0) < 60000) return;
    opened.delete(key);
    if (opened.size >= 64) opened.delete(opened.keys().next().value);
    opened.set(key, now);
    schedule(cwd, null);
  }
  const running = new Map(), RETRY_MS = { busy: 400, timeout: 400, loading: 2000, partial: 2000 }, MAX_PASSES = 60;
  const stale = Object.freeze({ memoryHeaderPrewarmStale: true });
  // entries:发送路径刚挑出的那一份(已按会话排除、核心与原生 CLI 过滤)。没给时按库里未过期的条目。
  async function pass(cwd, entries) {
    const token = await memorySnapshotToken(cwd, { usage: false });
    const config = await readConfig().catch(() => null);
    if (!config || config.semanticRetrievalV1 === false || !memoryVectorRecallEnabled(config)) return null;
    let registry;
    try { registry = await loadMemoryRegistry(cwd); } catch { return null; }
    const now = Date.now(), stats = memoryStatBaseline(registry), authority = registry.authority;
    if (typeof authority !== 'string' && registry.length) return null;
    if (Array.isArray(entries) && entries.length) {
      // 只编仍在库里、版本未变的那几条;库在此之后再变由 check 截住。
      const live = new Map(registry.map(entry => [memoryRetrievalKey(entry), entry]));
      registry = entries.map(entry => live.get(memoryRetrievalKey(entry))).filter(entry => entry && !memoryIsExpired(entry, now));
    } else {
      registry = registry.filter(entry => !memoryIsExpired(entry, now));
      // Align the first 128 with the actual send pool. Active core rows are
      // injected separately and would otherwise displace the last headers.
      const candidates = registry.filter(entry => entry.core);
      if (candidates.length) {
        const state = await resolveCoreMemoryState(cwd, candidates, config);
        const core = new Set(state.active.map(memoryRetrievalKey));
        registry = registry.filter(entry => !core.has(memoryRetrievalKey(entry)));
      }
    }
    const check = async (batch = []) => {
      const current = await memorySnapshotToken(cwd, { usage: false });
      if (current.library !== token.library || current.config !== token.config || batch.some(entry => memoryIsExpired(entry, Date.now()))) throw stale;
      if (current.configTrusted === false) {
        const live = await readConfig();
        if (live.semanticRetrievalV1 === false || !memoryVectorRecallEnabled(live)) throw stale;
      }
      if (authority && await memoryBodyAuthority() !== authority || !await memoryEntriesUnchanged(batch, stats)) throw stale;
    };
    let result;
    try { result = await memorySemanticRecall.prime(registry, { check, gapMs: 25, batchSize: 4, deadline: Date.now() + 120000 }); }
    catch (error) { if (error === stale) return 0; throw error; }
    // 打开纯语义补入时，记忆头编完再顺带编 32 条参照（常量文本，只编一次，之后命中缓存）。
    if (result.status === 'ready' && typeof memoryAutoSemanticAdditionsEnabled === 'function' && memoryAutoSemanticAdditionsEnabled(config)) result = await memorySemanticRecall.primeReference({ gapMs: 25, batchSize: 4, deadline: Date.now() + 120000 });
    return result.status === 'ready' ? null : Object.hasOwn(RETRY_MS, result.status) ? RETRY_MS[result.status] : null;
  }
  // null requests all live headers; undefined means no queued request.
  function mergeEntries(previous, incoming) {
    if (previous === undefined) return incoming;
    if (previous === null || incoming === null) return null;
    const combined = new Map(previous.map(entry => [memoryRetrievalKey(entry), entry]));
    for (const entry of incoming) combined.set(memoryRetrievalKey(entry), entry);
    return combined.size > 128 ? null : Array.from(combined.values());
  }
  function schedule(cwd, entries, debounce = false) {
    if (typeof cwd !== 'string') return;
    const key = cwd ? memoryProjectKey(cwd) : '', current = running.get(key), list = Array.isArray(entries) && entries.length ? entries.slice(0, 128) : null;
    if (current) {
      current.pending = mergeEntries(current.pending, list);
      if (current.timer && current.debouncing) {
        if (debounce) current.timer.refresh?.();
        else { clearTimeout(current.timer); current.debouncing = false; current.timer = setTimeout(current.step, 0); current.timer.unref?.(); }
      }
      return;
    }
    const state = { passes: 0, pending: list, debouncing: debounce, timer: null, step: null };
    running.set(key, state);
    const step = state.step = async () => {
      state.timer = null; state.debouncing = false;
      const requested = state.pending;
      state.pending = undefined;
      let delay = null;
      try { delay = await pass(cwd, requested); } catch { delay = null; }
      state.passes++;
      if (delay !== null && state.passes < MAX_PASSES) {
        state.pending = mergeEntries(state.pending, requested);
      } else {
        state.passes = 0;
        delay = 0;
      }
      if (state.pending === undefined) { running.delete(key); return; }
      state.timer = setTimeout(step, delay);
      state.timer.unref?.();
    };
    state.timer = setTimeout(step, debounce ? 2000 : 0); state.timer.unref?.();
  }
  return Object.freeze({ open, schedule, pending: () => running.size });
})();
Object.assign(MemorySemanticHooks, { opened: memoryHeaderPrewarm.open, changed: (cwd, owner) => { memorySemanticRetrieval?.forget(owner); if (SemanticRuntimeTransportProof.method() !== null) memoryHeaderPrewarm.schedule(cwd || '', null, true); }, prewarmGlobal: () => memoryHeaderPrewarm.schedule('', null, true), rank: (...args) => memorySemanticRecall.rank(...args), sendBudgetMs: query => memorySemanticRecall.sendBudgetMs(query), search: (...args) => memorySemanticRecall.search(...args), clear: () => { memorySemanticRecall.clear(); memorySemanticRetrieval?.clear(); } });
if(typeof SemanticPolicyConsumers!=='undefined')SemanticPolicyConsumers.add('memory');
