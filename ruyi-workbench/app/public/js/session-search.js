'use strict';

// 左栏线程搜索的请求流程：去抖、序号丢弃、续搜，以及第二组单独的那一发。零 DOM；判据全在 session-search-state.js。
// 从 session-experience.js 搬出（那里只剩接线）。顺序是这个模块的承诺：先问「包含这些词」，它给出完整的一发之后才问「可能相关」；
// 后一组慢、失败或没有，都不改动前一组。
import { nextSessionSearchState, failedSessionSearchState, sessionSearchFollowUp, sessionSearchRestartable, relatedFollowUp, RELATED_MOST } from './session-search-state.js';

export const SESSION_SEARCH_MIN_QUERY = 2;
const DEBOUNCE_MS = 200, WORDS_LIMIT = 50;
const hintsOf = state => (Array.isArray(state.some) ? state.some.map(row => String(row.id)) : []);
const nothing = query => ({ query, results: null, loading: false, failed: false });

// deps: { api, queryText(): string, changed(): void }；later／dropLater 只有测试换成假时钟。
export function createSessionSearch({ api, queryText, changed, later = (run, ms) => setTimeout(run, ms), dropLater = id => clearTimeout(id) }) {
  let state = nothing(''), timer = 0, seq = 0, abort = null, relatedTimer = 0, relatedAbort = null, hintsAsked = new Set();
  const route = (query, rest) => '/api/sessions/search?q=' + encodeURIComponent(query) + rest;

  function cancelRelated() {
    dropLater(relatedTimer); relatedTimer = 0;
    relatedAbort?.abort(); relatedAbort = null;
  }
  function cancel() {
    dropLater(timer); timer = 0; seq += 1;
    abort?.abort(); abort = null;
    cancelRelated();
  }

  async function askRelated(query, attempt = 0, restarted = false) {
    cancelRelated(); hintsAsked = new Set(hintsOf(state));
    const mine = relatedAbort = new AbortController(), current = () => relatedAbort === mine && state.query === query && queryText() === query;
    if (!state.related) state = { ...state, related: { state: 'asking', results: [] } };
    let related;
    try {
      const value = await api(route(query, '&part=related&limit=' + RELATED_MOST), { signal: mine.signal });
      related = value && value.ok && Array.isArray(value.results) ? { state: value.state, results: value.results, count: value.count, far: value.far } : { state: 'unavailable', results: [] };
    } catch (error) {
      if (!current()) return;
      if (!restarted && sessionSearchRestartable(error)) { relatedTimer = later(() => { if (current()) askRelated(query, attempt, true); }, 300); return; }
      related = { state: 'unavailable', results: [] };
    }
    if (!current()) return;
    state = { ...state, related };
    changed();
    const step = relatedFollowUp(related, attempt);
    if (step.next) relatedTimer = later(() => { if (current()) askRelated(query, attempt + 1); }, step.delayMs);
  }

  // resume:用户按下「继续搜索」—— 同一查询词手上已有的结果与覆盖率留着(修前按钮一按就先清成 null,等于又清空一次),
  // 连续超时的计数归零(用户亲手再要一次,退避从头算)。
  // restart:3.1 左栏续搜 —— 上一发被服务端以「前提变了」拒绝(409 …_changed,判据 sessionSearchRestartable),这是那一次静默重开:
  // 同一种请求(预览仍是预览、续搜仍是续搜)再发一遍,已画出的结果留着、不出错误说明;重开的这一发再被拒绝才报错。
  // from:上一发时间到了只搜到一半,从它说的地方接着搜。
  function schedule({ refreshAttempt = 0, continueIndex = false, resume = false, restart = false, from = '' } = {}) {
    const query = queryText();
    const kept = (refreshAttempt > 0 || resume || restart) && state.query === query ? state : null;
    const previous = kept && resume ? { ...kept, timeouts: 0, canResume: false } : kept;
    dropLater(timer); timer = 0; seq += 1; abort?.abort(); abort = null;
    if (!kept || resume) cancelRelated();
    if (query.length < SESSION_SEARCH_MIN_QUERY) {
      // 序号同样要推进:清空搜索框时可能还有一次请求在飞,不推序号的话它回来后会把已经清掉的搜索态又写回去。
      cancelRelated(); state = nothing(query); changed(); return;
    }
    state = previous ? { ...previous, loading: true, error: '' } : { ...nothing(query), loading: true };
    changed();
    timer = later(async () => {
      timer = 0;
      const own = ++seq, control = abort = new AbortController();
      let response = null, restartQuietly = false;
      try {
        const value = await api(route(query, '&limit=' + WORDS_LIMIT + (continueIndex ? '' : '&preview=1') + (from ? '&from=' + encodeURIComponent(from) : '')), { signal: control.signal });
        if (own !== seq) return;
        // ok:false(如 session_search.disabled):回退标题子串过滤,与修前一致;不是错误,不出说明。
        if (value && value.ok && Array.isArray(value.results)) { response = value; state = nextSessionSearchState(state.query === query ? { ...previous, related: state.related, query } : previous, value, query, { from }); }
        else state = { ...nothing(query), failed: true };
      } catch (error) {
        if (own !== seq) return;
        // 3.1:「前提变了」的 409 先静默重开一次(状态仍是发请求前那份:结果留着、还在加载,不出错误说明)。
        if (!restart && sessionSearchRestartable(error)) restartQuietly = true;
        // 5xx／断网(以及重开后仍被拒绝):保留上一次的结果,说一句人话,允许「继续搜索」重试。
        else state = failedSessionSearchState(previous && state.query === query ? { ...previous, related: state.related } : previous, query, error);   // 第二组可能正好在这中间回来
      } finally {
        if (abort === control) abort = null;
      }
      if (query !== queryText()) return;
      if (restartQuietly) { schedule({ refreshAttempt, continueIndex, resume, restart: true, from }); return; }
      const step = response ? sessionSearchFollowUp({ response, previous, refreshAttempt, timeouts: state.timeouts || 0 }) : null;
      // 两发之间的空档(等下一发的那 0.5–4 s)也是「准备中」:说明不在「准备中」与别的状态之间来回跳。
      if (step && step.next) state = { ...state, continuing: true };
      if (step && !step.next && step.resume) state = { ...state, canResume: true };
      // relatedAbort 空着：还没问过，或者被「继续搜索」停掉了（停掉的那一发不会再回来，要重新问；第一组这一发失败了也一样）。
      const first = !relatedAbort && (response ? continueIndex || response.lexicalPreview !== true : Boolean(state.related));
      if (first && !state.related) state = { ...state, related: { state: 'asking', results: [] } };
      changed();
      // 分几段搜完的大库：第二组问过以后又来了只沾几个词的行。搜完时再问一次，它才说得出这几行里哪些意思不近。
      if (first || relatedAbort && response && state.asks && !(step && step.next) && hintsOf(state).some(id => !hintsAsked.has(id))) askRelated(query);
      if (step && step.next) timer = later(() => { if (query === queryText()) schedule({ refreshAttempt: refreshAttempt + 1, continueIndex: true, from: step.from || '' }); }, step.delayMs);
    }, refreshAttempt > 0 ? 0 : DEBOUNCE_MS);
  }

  return { schedule, cancel, current: () => state, resume: () => schedule({ continueIndex: true, resume: true }) };
}
