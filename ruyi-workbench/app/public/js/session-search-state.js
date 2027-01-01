'use strict';

// 150 号文 U2／U11，3.3 起分两组：左栏线程搜索的客户端状态机（纯函数、零 DOM、零 import、零 fetch）。
// 请求、去抖、序号丢弃只住 session-search.js 一处；本文件只回答这几个问题：
//   ① 一发回包怎么并进已有状态（超时的空回包不许把已出的结果清掉；时间到了没搜完的，后一段接在后面）—— nextSessionSearchState／failedSessionSearchState；
//   ② 回包之后要不要接着搜、隔多久、从哪里接 —— sessionSearchFollowUp；第二组要不要再问 —— relatedFollowUp；
//   ③ 搜索框下那一句、两组各自标题下那一句说什么（按状态互斥，只说一件事）—— sessionSearchNotices／wordsNotice／relatedNotice；
//   ④ 一发被服务端以「前提变了」拒绝（409 …_changed）时值不值得静默重开一次 —— sessionSearchRestartable；
//   ⑤ 两组各列哪些线程、什么顺序 —— searchSections。第一组只有真含这些词的；第二组是猜测，永远不与第一组重复。
// dev-harness/unit/session-search-state.test.js 直接 import 跑真值表。

export const SESSION_SEARCH_REFRESH_MS = 500;
// 151 阶段 4A 二审 (d):后台在等(首屏静默期、回合在跑)时放慢续拉,别每 0.5 s 打一发只为看它还在等。
export const SESSION_SEARCH_WAITING_MS = 2500;
export const SESSION_SEARCH_MAX_REFRESH = 127;
// 连续超时的退避：第 1、2、3、4 次超时之后分别等 0.5／1／2／4 s 再接着搜；第 5 次超时就停下，交给「继续搜索」。
export const SESSION_SEARCH_TIMEOUT_BACKOFF_MS = Object.freeze([500, 1000, 2000, 4000]);

// Resolve only against the authorized session just opened. Search snippets can be projected or
// redacted, so never use a fuzzy text match to substitute another message or attachment.
export function searchMessageIndex(session, hit) {
  const ref = hit?.reference;
  if (!ref || !session?.id || hit.id !== session.id || ref.sessionId !== session.id ||
      (ref.session && ref.session.id !== session.id) ||
      ref.coordinate !== 'utf16' || !Array.isArray(session.messages) ||
      typeof hit.snippet !== 'string' || !hit.snippet) return -1;
  const { snippetStart, snippetEnd, matchStart, matchEnd } = ref;
  if (![snippetStart, snippetEnd, matchStart, matchEnd].every(Number.isSafeInteger) ||
      snippetStart < 0 || matchStart < snippetStart || matchEnd <= matchStart ||
      matchEnd > snippetEnd || snippetEnd - snippetStart !== hit.snippet.length) return -1;
  if (typeof ref.source !== 'string' ||
      !/^(?:content(?:\.\d+(?:\.text)?)?|blocks\.\d+(?:\.text)?|segments\.\d+\.text|attachments\.\d+\.(?:textPreview|transcript|ocrText))$/.test(ref.source)) return -1;

  const path = ref.source.split('.');
  const matchesExcerpt = message => {
    let field = message;
    for (const key of path) field = field?.[key];
    return typeof field === 'string' && snippetEnd <= field.length && field.startsWith(hit.snippet, snippetStart);
  };
  const messages = session.messages;
  let index;
  if (ref.messageIdBasis === 'intrinsic' && typeof ref.messageId === 'string' && ref.messageId) {
    index = messages.findIndex(message => message?.id === ref.messageId);
    if (index < 0 || messages.some((message, i) => i !== index && message?.id === ref.messageId)) return -1;
  } else if (ref.messageIdBasis === 'physical-ordinal') {
    index = ref.messageOrdinal;
    if (!Number.isSafeInteger(index) || index < 0 || index >= messages.length ||
        ref.messageId !== 'legacy-ordinal:' + index || /^[A-Za-z0-9_.:-]{1,256}$/.test(messages[index]?.id || '') ||
        messages.some((message, i) => i !== index && matchesExcerpt(message))) return -1;
  } else return -1;
  const message = messages[index];
  const turn = message?.turnSeq ?? message?.turnSummary?.turnSeq;
  if (Number.isSafeInteger(turn) && turn !== ref.turnSeq) return -1;
  return matchesExcerpt(message) ? index : -1;
}

// 这一发是不是「超时」：整发到点、什么都没来得及给（reason:'deadline'／coverage.phase==='timeout'）。搜到一半到点的不算：
// 那一发带着已经搜到的和 next，见 nextSessionSearchState。
export function sessionSearchTimedOut(response) {
  if (!response || typeof response !== 'object') return false;
  return response.reason === 'deadline'
    || Boolean(response.coverage && response.coverage.phase === 'timeout');
}

// 这一发是不是「被索引变化顶掉」：服务端核对到一半索引变了（另一处建/删索引落了盘），不交半截结果，回 partial + reason:'index_changed'
// 的空结果。它和超时一样不是「搜过了、没有」，不许把左栏已画出的结果清成「没有匹配的线程」（3.1 左栏续搜）。
export function sessionSearchSuperseded(response) {
  return Boolean(response && typeof response === 'object' && response.reason === 'index_changed' && response.partial === true);
}

// 3.1（左栏续搜 409）：服务端在一发搜索途中发现它依赖的前提变了（目的地/来源/索引/授权范围，码以 _changed 结尾、409）就整发拒绝，
// 不交半截结果。再问一遍就是一发全新的、从头授权与复核的搜索，所以界面先静默重开【一次】，第二次还被拒绝才报错（已有结果照旧留着）。
// 别的失败（5xx、断网、鉴权）不在此列，照旧直接报。
const RESTARTABLE_SEARCH_CODE = /^session_(?:search|fulltext)\.[a-z_]*changed$/;
export function sessionSearchRestartable(error) {
  if (!error || Number(error.status) !== 409) return false;
  let code = typeof error.code === 'string' ? error.code : '';
  if (!code) {
    try {
      const body = JSON.parse(String(error.message || ''));
      code = String((body && body.error && typeof body.error === 'object' && body.error.code) || (body && body.code) || '');
    } catch { code = ''; }
  }
  return RESTARTABLE_SEARCH_CODE.test(code);
}

function sameQuery(previous, query) {
  return previous && typeof previous === 'object' && previous.query === query ? previous : null;
}

const list = value => (Array.isArray(value) ? value : []);
const idOf = row => String((row && row.id) || '');
// 接在后面的一段：同一条线程只列一次，先到的那一行留着。
const appended = (rows, more) => { const seen = new Set(rows.map(idOf)); return rows.concat(more.filter(row => !seen.has(idOf(row)))); };

// 一发里少了的命中,多半不是不含这些词了:那条线程刚被写过、正等着重读（服务端点名,response.rereading）,或者这一轮还没搜到它那一段
// （next）。这样的行先留在原处 —— 人可能正要点它,焦点也在那一行上。别的照新的一发:删掉的、不再含这些词的,当场就不在了。
// 原处＝跟在原来排它前面、现在还在的那一行后面;前面没有了,就排在原来后面那一行的前面。
function stillListed(before, now, waits) {
  const out = now.slice(), at = id => out.findIndex(row => idOf(row) === id), given = new Set(now.map(idOf));
  before.forEach((row, n) => {
    if (given.has(idOf(row)) || !waits(idOf(row))) return;
    let place = -1;
    for (let k = n - 1; k >= 0 && place < 0; k -= 1) { const found = at(idOf(before[k])); if (found >= 0) place = found + 1; }
    for (let k = n + 1; k < before.length && place < 0; k += 1) place = at(idOf(before[k]));
    out.splice(place < 0 ? out.length : place, 0, row);
  });
  return out;
}

// 「没读完」的数和它点了名的那些是一份：留就一起留，换就一起换。只留一半，删掉的那条会去抵别的一条真的没读的。
const unreadOf = state => ({ coverage: state.coverage, skippedActive: state.skippedActive, waiting: state.waiting, cutShort: state.cutShort, cutThreads: state.cutThreads });

// ① 成功回包（ok + results 数组）并进状态。超时（或被索引变化顶掉）且本次结果为空、上一次同一查询词手上有结果时：
// 保留上一次的结果与上一次的覆盖率（timedOut 照实记下，说明那一句据此说「已暂停」）。
// 换了查询词（previous.query 不同）就是全新状态，计数归零。from：这一发是上一发 next 之后的那一段，接在后面、总数相加；
// 途中刚被写过的（moved）可能前面已经数过，手上没有的才加一。response.whole：服务端换了一种搜法，这一发又是整库的，总数以它为准。
export function nextSessionSearchState(previous, response, query, { from = '' } = {}) {
  const prior = sameQuery(previous, query);
  const timedOut = sessionSearchTimedOut(response);
  const timeouts = timedOut ? ((prior && Number(prior.timeouts)) || 0) + 1 : 0;
  const results = list(response && response.results), some = list(response && response.some);
  // answer：服务端这一轮（一发,或接着搜的几发）说的,总数只从它算;results／some 是屏上列的,多出留着的那几行。
  const round = from && prior && prior.answer ? prior.answer : null, whole = !round || response.whole === true;
  const total = Number.isSafeInteger(response && response.total) ? response.total : results.length;
  const known = round ? new Set(round.results.map(idOf)) : null, moved = round ? results.filter(row => row.moved && !known.has(idOf(row))).length : 0;
  const answer = { results: round ? appended(round.results, results) : results, some: round ? appended(round.some, some) : some, total: whole ? total : total + round.total + moved };
  const next = (response && response.next) || '', unread = new Set(list(response && response.rereading).map(String)), waits = id => Boolean(next) || unread.has(id);
  const listed = prior ? stillListed(list(prior.results), answer.results, waits) : answer.results, given = new Set(answer.results.map(idOf));
  // 点了名的那几条服务端没有数;因为还没搜到而留着的,可能已经数在里面了（它给的行比数的少）。
  const uncounted = listed.filter(row => unread.has(idOf(row)) && !given.has(idOf(row))).length;
  const fresh = {
    query, loading: false, failed: false, answer,
    results: listed, total: Math.max(answer.total + uncounted, listed.length),
    some: prior ? stillListed(list(prior.some), answer.some, waits) : answer.some,
    asks: Boolean((response && response.asks) || (round && prior.asks)),   // 打的是一整句问话（服务端说的）：只沾几个词的那几行等第二组回来再列，见 searchSections
    codeOnly: (whole ? 0 : Number(prior.codeOnly) || 0) + (Number(response && response.codeOnly) || 0),   // 只写着那个编号、别的词一个都没有的线程太多，没有逐条列出
    coverage: response && response.coverage, next,
    cutShort: (whole ? 0 : Number(prior.cutShort) || 0) + (Number(response && response.coverage && response.coverage.cutShort) || 0),   // 太长、只读了一部分的
    lexicalPreview: Boolean(response && response.lexicalPreview === true),
    // 「没读完」那个数里都有谁（服务端点名）：删掉了的就不再算，见 unreadThreads。太长、只读了一部分的跟着这一轮记着。
    waiting: list(response && response.waiting),
    cutThreads: (whole ? [] : list(prior.cutThreads)).concat((response && response.cut) || []),
    related: prior ? prior.related : undefined,
    timedOut, timeouts,
    ...(response && response.skippedActive > 0 ? { skippedActive: response.skippedActive } : {}),   // 正在运行、这次没有搜的对话
  };
  if ((timedOut || sessionSearchSuperseded(response)) && !results.length && prior && Array.isArray(prior.results) && prior.results.length) {
    return { ...fresh, ...unreadOf(prior.coverage ? prior : fresh), results: prior.results, total: prior.total, some: list(prior.some), asks: prior.asks, codeOnly: prior.codeOnly, next: '', lexicalPreview: false, kept: true };
  }
  return fresh;
}

// ① 请求抛错（5xx、断网）：保留上一次同一查询词的结果，记下错误类别，允许「继续搜索」重试。
// 手上没有结果就是 results:null —— 左栏照旧回退到标题子串过滤（113b 的兜底路径一字未改）。
export function failedSessionSearchState(previous, query, error) {
  const prior = sameQuery(previous, query);
  const status = Number(error && error.status) || 0;
  const keep = prior && Array.isArray(prior.results) ? prior : null;
  return {
    query, results: keep ? keep.results : null, loading: false, failed: true,
    ...(keep ? { total: keep.total, some: list(keep.some), related: keep.related } : {}),
    ...unreadOf(keep || {}),
    error: status >= 500 ? 'server' : 'network', timedOut: false, timeouts: 0, canResume: true,
  };
}

// ② 回包之后：{ next:true, delayMs, from? } 接着搜；{ next:false, resume } 停下（resume 为真则露出「继续搜索」）。
//   · 时间到了只搜到一半（response.next）→ 马上从那里接着搜，手上的先画着；
//   · 索引还在建、还在往前走 → 隔一会儿整份再问；
//   · 本发超时 → 等待时长按连续超时次数退避；连续超时超过退避表长度就停；停在超时上一律 resume（界面说「超时已暂停」，按钮必须在）。
export function sessionSearchFollowUp({ response, previous, refreshAttempt = 0, timeouts = 0 } = {}) {
  const coverage = response && response.coverage;
  const sourcePending = Boolean(coverage && coverage.complete === false && coverage.pendingSessions > 0
    && ['pending', 'building', 'idle'].includes(coverage.phase));
  const sourceAdvanced = Boolean(coverage && coverage.phase === 'timeout' && coverage.preparedThisRequest > 0)
    || (sourcePending && Number.isSafeInteger(coverage.indexedSessions)
      && coverage.indexedSessions > ((previous && previous.coverage && previous.coverage.indexedSessions) ?? 0));
  const lexicalPreview = Boolean(response && response.lexicalPreview === true);
  // 被索引变化顶掉的那一发没有给出答案：接着再问（与预览同一节奏），不当成「搜完了」停下。
  const superseded = sessionSearchSuperseded(response);
  // 151 阶段 4A:索引由后台建。后台还在建(哪怕这两发之间计数没涨,比如正在建一条大会话)就接着拉;
  // 只剩被跳过的会话(超出预算,稍后自动重试)时不再空转。
  const background = coverage && coverage.background;
  const skippedOnly = Boolean(background && background.skippedSessions > 0 && coverage.pendingSessions <= background.skippedSessions);
  const backgroundBusy = Boolean(background && ['building', 'waiting'].includes(background.state) && !skippedOnly && sourcePending);
  const halfway = Boolean(!lexicalPreview && response && response.next), cut = Boolean(!lexicalPreview && coverage && coverage.unsearchedSessions > 0);
  if (halfway && refreshAttempt < SESSION_SEARCH_MAX_REFRESH) return { next: true, delayMs: 0, from: response.next };
  // 暂停的只是建索引：预览后面那一发照样要问，它把已索引的读完，第二组也等它。
  const phase = coverage && coverage.phase;
  const canContinue = phase !== 'disabled' && (lexicalPreview || phase !== 'paused' && (superseded || sourceAdvanced || backgroundBusy));
  const timedOut = sessionSearchTimedOut(response);
  const backoffSpent = timedOut && timeouts > SESSION_SEARCH_TIMEOUT_BACKOFF_MS.length;
  if (canContinue && refreshAttempt < SESSION_SEARCH_MAX_REFRESH && !backoffSpent) {
    const delayMs = timedOut
      ? SESSION_SEARCH_TIMEOUT_BACKOFF_MS[Math.min(Math.max(timeouts, 1), SESSION_SEARCH_TIMEOUT_BACKOFF_MS.length) - 1]
      : background && background.state === 'waiting' ? SESSION_SEARCH_WAITING_MS : SESSION_SEARCH_REFRESH_MS;
    return { next: true, delayMs };
  }
  return { next: false, resume: Boolean(timedOut || superseded || sourcePending || halfway || cut) };
}

// ② 第二组自己的一发回来之后要不要再问。模型还在加载就隔几秒再问，一分钟为限；没来得及的再试一次。「只准备好了一部分」不追着问：
// 每问一次，后台就要停下来让一次路。
export const RELATED_RETRY_MS = 3000;
export function relatedFollowUp(related, attempt = 0) {
  const state = related && related.state;
  return (state === 'loading' && attempt < 20) || (state === 'timeout' && attempt < 1) ? { next: true, delayMs: RELATED_RETRY_MS } : { next: false };
}

function coverageCounts(coverage) {
  return coverage && Number.isSafeInteger(coverage.indexedSessions) && Number.isSafeInteger(coverage.sessions)
    ? { indexed: coverage.indexedSessions, total: coverage.sessions } : null;
}

// ③ 搜索框下的说明：返回 [{ key, params }]。第一条是【互斥】的主说明，按下面的先后只取一条：
//   出错 → 准备中（关键词预览、索引尚未完成或在等整次超时的重试）→ 超时已暂停可继续 → 索引已暂停 → 部分覆盖可继续 → 完成（覆盖率）。
// 只有「完成」那一档才在后面附「另有 N 个附件／消息待验证」—— 它们与主说明不矛盾，其余各档不附，免得一句话压住列表。
// plain: the old look, which says it as it always did.
export function sessionSearchNotices(state, { plain = false } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const coverage = s.coverage || null;
  const counts = coverageCounts(coverage);
  if (s.error) {
    if (!(Array.isArray(s.results) && s.results.length)) return [{ key: 'session.searchFailedEmpty' }];
    // 保留下来的上一次覆盖率一并说出来:用户知道手上这批结果是在索引到哪一步时搜出来的。
    return [counts ? { key: 'session.searchFailedCoverage', params: counts } : { key: 'session.searchFailed' }];
  }
  if (s.next) return [{ key: s.canResume ? 'session.searchStopped' : 'session.searchHalfway', params: { count: coverage?.unsearchedSessions } }];
  // 暂停着就没有「正在准备」这回事，还在问的时候也一样。全都索引过的话，暂停不影响这次搜索。
  const paused = coverage && coverage.phase === 'paused' && !s.timedOut && (coverage.complete !== true || s.loading || s.continuing);
  if (paused) return [counts ? { key: coverage.complete === true ? 'session.searchCoverage' : 'session.searchIndexPaused', params: counts } : { key: 'session.searchPaused' }];
  const waitingForIndex = (s.loading || s.continuing) && (coverage?.complete !== true || s.timedOut);
  if (waitingForIndex || (s.lexicalPreview && !s.canResume)) {
    if (s.lexicalPreview && !(Array.isArray(s.results) && s.results.length)) return [!plain && counts && coverage.complete === false ? { key: 'session.searchIndexing', params: counts } : { key: 'session.searchPreviewEmpty' }];
    // 进度量得到(上一发带回了覆盖率)就并进同一句里说 —— 索引确实在推进,不让用户以为卡住了。
    const preparing = coverage && coverage.phase !== 'timeout' && coverage.complete === false ? counts : null;
    const none = !plain && Array.isArray(s.results) && !s.results.length;   // 还一条都没有：说到哪一步了，不说「先显示结果」
    return [preparing ? { key: none ? 'session.searchIndexing' : 'session.searchPreparingCoverage', params: preparing } : { key: 'session.searchPreparing' }];
  }
  if (s.timedOut || (coverage && coverage.phase === 'timeout')) {
    const known = coverage && coverage.phase !== 'timeout' ? counts : null;
    return [known ? { key: 'session.searchTimeoutPaused', params: known } : { key: 'session.searchProgressUnavailable' }];
  }
  const skipped = coverage && coverage.background && coverage.background.skippedSessions > 0 ? coverage.background.skippedSessions : 0;
  if (skipped && counts && coverage.complete === false) return [{ key: 'session.searchSkippedSessions', params: { ...counts, count: skipped } }];
  if (s.skippedActive > 0 && counts) return [{ key: 'session.searchActiveSkipped', params: { ...counts, count: s.skippedActive } }];
  if (s.canResume && counts && coverage.complete === false) return [{ key: 'session.searchPartialResumable', params: counts }];
  if (!counts) return [];
  const out = [{ key: 'session.searchCoverage', params: counts }];
  if (coverage.attachments && coverage.attachments.unverifiedFullText > 0) out.push({ key: 'session.searchUnverifiedAttachments', params: { count: coverage.attachments.unverifiedFullText } });
  if (coverage.messages && coverage.messages.unverifiedText > 0) out.push({ key: 'session.searchUnverifiedMessages', params: { count: coverage.messages.unverifiedText } });
  return out;
}

// 还有几条线程没读完：没读到的、等着重读的、正在运行没有搜的、太长只读了一部分的。gone 里的已经删了，服务端点过名的就不再算它。
export function unreadThreads(state, gone = new Set()) {
  const s = state && typeof state === 'object' ? state : {}, coverage = s.coverage || {}, lost = [...list(s.waiting), ...list(s.cutThreads)].filter(id => gone.has(id)).length;
  return Math.max(0, (coverage.unsearchedSessions || 0) + (coverage.pendingSessions || 0) + (s.skippedActive || 0) + (s.cutShort || 0) - lost);
}
// ③ 第一组空着时那一句。「没有」只在每一条都读过之后才说。hidden：命中了、行还在取的条数（取过了没有的不算命中，见 searchSections 的 gone）。
export function wordsNotice(state, hidden = 0, gone = new Set()) {
  const s = state && typeof state === 'object' ? state : {};
  if (hidden > 0) return { key: 'session.searchWordsRows', params: { count: hidden } };
  if (s.failed && !s.loading) return { key: 'session.searchWordsNames' };
  if (!s.loading && !Array.isArray(s.results) && String(s.query || '').length < 2) return { key: 'session.searchWordsShort' };
  if (!Array.isArray(s.results) || s.loading && !s.results.length && !s.coverage) return { key: 'session.searchWordsLooking' };
  const unread = unreadThreads(s, gone);
  if (s.canResume && !unread && !s.loading && !s.continuing) return { key: 'session.searchWordsStopped' };   // 停下了，等人按「继续搜索」：没有谁在找
  if (s.lexicalPreview || s.timedOut || unread) return unread ? { key: 'session.searchWordsNoneYet', params: { count: unread } } : { key: 'session.searchWordsLooking' };
  return { key: 'session.searchWordsNone' };
}
// ③ 第二组标题下那一句：有结果时先说清这是猜测，准备不全时补一句到了哪一步；没有结果时说为什么没有。
const RELATED_EMPTY = Object.freeze({ code: 'session.relatedCode', loading: 'session.relatedLoading', off: 'session.relatedOff', paused: 'session.relatedPaused',
  unavailable: 'session.relatedUnavailable', timeout: 'session.relatedTimeout' });
export function relatedNotice(related, shown, codeOnly = 0) {
  if (shown > 0) {
    // 问编号时还有没列出的：列了几行也要说有多少个，里面可能就有答案（比如另一种语言写的）。
    if (codeOnly > 0) return { key: 'session.relatedCodeRowsMore', params: { count: codeOnly } };
    if (related && related.state === 'code') return { key: 'session.relatedCodeRows' };   // 没有按意思比过：这几行是因为写着那个编号
    const count = related && related.count;
    return count && count.prepared < count.sessions ? { key: 'session.relatedPartial', params: { prepared: count.prepared, total: count.sessions } } : { key: 'session.relatedGuess' };
  }
  if (!related || related.state === 'asking') return { key: 'session.relatedAsking' };
  if (codeOnly > 0) return { key: 'session.relatedCodeMany', params: { count: codeOnly } };   // 有很多，只是没列：不能让人以为没有
  if (RELATED_EMPTY[related.state]) return { key: RELATED_EMPTY[related.state] };
  const count = related.count;
  if (count && count.above > 0) return { key: 'session.relatedAbove' };   // 意思相近的都含这些词，已经在第一组里
  return count && count.prepared < count.sessions ? { key: 'session.relatedNoneYet', params: { prepared: count.prepared, total: count.sessions } } : { key: 'session.relatedNone' };
}

// ⑤ 意思相近的与含有其中几个词的轮流排，意思相近的在前，谁也挤不掉谁。工具那一面是服务端 13ao 的 mix，同一条规则。
export function mixRelated(near, some, limit) {
  const out = [], seen = new Set(), lists = [list(near).slice(), list(some).slice()];
  for (let turn = 0; out.length < limit && (lists[0].length || lists[1].length); turn += 1) {
    const row = lists[turn % 2].shift();
    if (!row || seen.has(idOf(row))) continue;
    seen.add(idOf(row)); out.push(row);
  }
  return out;
}
export const RELATED_SHOWN = 5;
export const RELATED_MOST = 10;
// named：左栏自己按显示名、任务名、文件夹认出来的线程 id（服务端搜的是会话里存的标题）。它们也真含这些字，排在服务端给的后面。
// 一整句问话里只有一两个寻常词对得上、意思又不近的（服务端在 related.far 里点了名），不列：那一行什么也没说。第二组还没回来时
// 先不列这些行，免得人正要点就没了。短的几个词、按编号找、模型没开或还没好的时候，服务端不点名，照旧都列。
// gone：删掉了的、已经没有行可画的线程 id。手上这份回包还带着它们：两组都不列，总数也减去。
export function searchSections(state, named = [], gone = new Set()) {
  const there = row => !gone.has(idOf(row)), s = state && typeof state === 'object' ? state : {}, words = list(s.results).filter(there), listed = new Set(words.map(idOf));
  const lost = list(s.results).length - words.length;
  for (const id of named) if (id && !listed.has(id) && !gone.has(id)) { listed.add(id); words.push({ id, named: true }); }
  // 服务端命中的比给出的行多时，名字里有这些字的多半已经数在里面了，不再加一遍。
  const given = list(s.results).length, extra = Number(s.total) > given ? 0 : words.length - (given - lost), below = row => there(row) && !listed.has(idOf(row));
  const far = new Set(list(s.related && s.related.far).map(String)), waiting = s.asks === true && Boolean(s.related) && s.related.state === 'asking';
  const hints = waiting ? [] : list(s.some).filter(row => below(row) && !far.has(idOf(row)));
  const related = mixRelated(list(s.related && s.related.results).filter(below), hints, RELATED_MOST);
  return { words, total: Math.max(words.length, (Number(s.total) || 0) - lost + extra), related };
}
