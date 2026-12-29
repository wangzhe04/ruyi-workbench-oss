'use strict';
// Unit(150 号文 U2／U11):左栏线程搜索 —— 超时不清空已有结果、连续超时退避后停在「继续搜索」、说明按状态互斥只说一件事。
//
//   [P] 纯函数真值表(public/js/session-search-state.js,直接 import):并状态、续搜判据、说明的互斥选择;
//   [S] 真的请求流程(public/js/session-search.js,直接 import),api 与时钟换成桩:第一发有结果、之后连发超时空回包 ——
//       结果不被清空;等待 0.5 → 1 → 2 → 4 s;第 5 次超时停下、按钮露出;说明只有一句且不再自相矛盾;
//       按「继续搜索」续搜期间结果仍在;5xx 不清空并给人话;换查询词整份重置。
//   [G] 3.3 的两组:谁在哪一组、什么顺序、标题下那一句。
//   [D] 命中的线程删掉了(在这里、或在另一个窗口):两组、总数、那一句都不再算它;行还没取来和已经没有了是两回事。
//   [L] 中英两份 locale 都有新键;英文说明不超过两行(按左栏 268 px、约 44 个字符一行估)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const publicRoot = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const statePath = path.join(publicRoot, 'js/session-search-state.js');
const locales = Object.fromEntries(['zh-CN', 'en-US'].map(name => [name, JSON.parse(fs.readFileSync(path.join(publicRoot, 'locales', name + '.json'), 'utf8'))]));
const loadState = () => import(pathToFileURL(statePath).href);

test('a search hit follows its stable message ID and verifies the current field before navigating', async () => {
  const { searchMessageIndex } = await loadState();
  const message = { id: 'target', turnSeq: 4, segments: [{ text: '😀needle!' }] };
  const session = { id: 'A', messages: [{ id: 'other' }, message] };
  const reference = { sessionId: 'A', coordinate: 'utf16', source: 'segments.0.text',
    messageId: 'target', messageIdBasis: 'intrinsic', messageOrdinal: 0, turnSeq: 4,
    matchStart: 2, matchEnd: 8, snippetStart: 2, snippetEnd: 9 };
  const hit = { id: 'A', snippet: 'needle!', reference };
  assert.equal(searchMessageIndex(session, hit), 1);
  for (const patch of [{ sessionId: 'B' }, { turnSeq: 7 }, { source: 'attachments.0.extractedText' },
    { coordinate: 'bytes' }, { snippetStart: null }, { matchEnd: 100 }]) {
    assert.equal(searchMessageIndex(session, { ...hit, reference: { ...reference, ...patch } }), -1);
  }
  assert.equal(searchMessageIndex(session, { ...hit, snippet: 'changed' }), -1);
  assert.equal(searchMessageIndex(session, { ...hit, reference: null }), -1);
  assert.equal(searchMessageIndex({ ...session, messages: [message, message] }, hit), -1);
  assert.equal(searchMessageIndex({ ...session, messages: [] }, hit), -1);
});

test('an ordinal-only citation requires the original position and an unambiguous matching excerpt', async () => {
  const { searchMessageIndex } = await loadState();
  const message = { messageId: 'old-format', content: 'needle' };
  const other = { content: 'unrelated' };
  const hit = { id: 'A', snippet: 'needle', reference: { sessionId: 'A', source: 'content', coordinate: 'utf16',
    messageId: 'legacy-ordinal:0', messageIdBasis: 'physical-ordinal', messageOrdinal: 0, turnSeq: 1,
    matchStart: 0, matchEnd: 6, snippetStart: 0, snippetEnd: 6 } };
  const resolve = messages => searchMessageIndex({ id: 'A', messages }, hit);
  assert.equal(resolve([message, other]), 0);
  assert.equal(resolve([other, message]), -1);
  assert.equal(resolve([message, { ...message }]), -1);
  assert.equal(resolve([{ ...message, id: 'replacement' }]), -1);
});

const hits = ids => ids.map(id => ({ id, title: 'T ' + id, snippet: 's ' + id }));
const pendingCoverage = (indexed, total = 100) => ({ phase: 'idle', complete: false, sessions: total, indexedSessions: indexed, pendingSessions: total - indexed });
const timeoutResponse = (prepared = 1) => ({ ok: true, query: 'ab', results: [], indexed: null, partial: true, reason: 'deadline',
  coverage: { phase: 'timeout', sessions: null, indexedSessions: null, pendingSessions: null, complete: false, preparedThisRequest: prepared } });

test('[P] 并状态:超时空回包保留上一次的结果与覆盖率;换查询词重置;5xx 保留并记错误类别', async () => {
  const S = await loadState();
  const first = S.nextSessionSearchState(null, { ok: true, results: hits(['A', 'B']), coverage: pendingCoverage(10) }, 'ab');
  assert.deepEqual(first.results.map(r => r.id), ['A', 'B']);
  assert.equal(first.timeouts, 0);
  const t1 = S.nextSessionSearchState(first, timeoutResponse(), 'ab');
  assert.deepEqual(t1.results.map(r => r.id), ['A', 'B'], '超时空回包不清空');
  assert.equal(t1.coverage.indexedSessions, 10, '上一次覆盖率留着');
  assert.equal(t1.timedOut, true);
  assert.equal(t1.timeouts, 1);
  assert.equal(S.nextSessionSearchState(t1, timeoutResponse(), 'ab').timeouts, 2, '连续超时累计');
  const fresh = S.nextSessionSearchState(t1, timeoutResponse(), 'cd');
  assert.deepEqual(fresh.results, [], '换查询词不借旧结果');
  assert.equal(fresh.timeouts, 1);
  const withNew = S.nextSessionSearchState(t1, { ...timeoutResponse(), results: hits(['C']) }, 'ab');
  assert.deepEqual(withNew.results.map(r => r.id), ['C'], '超时但带结果:用新结果');
  const ok = S.nextSessionSearchState(t1, { ok: true, results: hits(['A']), coverage: pendingCoverage(20) }, 'ab');
  assert.equal(ok.timeouts, 0, '一发正常回包计数归零');
  assert.equal(S.sessionSearchTimedOut({ reason: 'deadline' }), true, '源级截止算');
  assert.equal(S.sessionSearchTimedOut({ coverage: { phase: 'idle' } }), false);
  const failed = S.failedSessionSearchState(first, 'ab', Object.assign(Error('boom'), { status: 500 }));
  assert.deepEqual(failed.results.map(r => r.id), ['A', 'B'], '5xx 不清空');
  assert.equal(failed.error, 'server');
  assert.equal(failed.canResume, true);
  const failedEmpty = S.failedSessionSearchState(null, 'ab', Error('offline'));
  assert.equal(failedEmpty.results, null, '没有旧结果 → 回退标题过滤');
  assert.equal(failedEmpty.error, 'network');
});

test('[P] 续搜:超时退避 0.5/1/2/4 s,第 5 次停下并要求露出「继续搜索」;零进展超时直接停', async () => {
  const S = await loadState();
  const delays = [];
  for (let n = 1; n <= 4; n++) {
    const step = S.sessionSearchFollowUp({ response: timeoutResponse(1), previous: null, refreshAttempt: n, timeouts: n });
    assert.equal(step.next, true, `第 ${n} 次超时仍续搜`);
    delays.push(step.delayMs);
  }
  assert.deepEqual(delays, [500, 1000, 2000, 4000]);
  assert.deepEqual(S.sessionSearchFollowUp({ response: timeoutResponse(1), refreshAttempt: 5, timeouts: 5 }), { next: false, resume: true });
  assert.deepEqual(S.sessionSearchFollowUp({ response: timeoutResponse(0), refreshAttempt: 1, timeouts: 1 }), { next: false, resume: true }, '零进展超时不轮询');
  const normal = S.sessionSearchFollowUp({ response: { ok: true, results: [], coverage: pendingCoverage(20) }, previous: { coverage: pendingCoverage(10) }, refreshAttempt: 2, timeouts: 0 });
  assert.deepEqual(normal, { next: true, delayMs: 500 }, '非超时续搜节奏不变');
  assert.equal(S.sessionSearchFollowUp({ response: { ok: true, results: [], coverage: pendingCoverage(20) }, previous: { coverage: pendingCoverage(10) }, refreshAttempt: 127 }).next, false, '上限 127 不变');
  assert.deepEqual(S.sessionSearchFollowUp({ response: { ok: true, results: [], coverage: pendingCoverage(20) }, previous: { coverage: pendingCoverage(20) } }), { next: false, resume: true }, '无进展的部分覆盖停下可继续');
});

const PLACE = '2026-01-02T00:00:00.000Z~sess_b~2026-03-01T00:00:00.000Z';
test('[P] 时间到了只搜到一半:马上从那里接着搜,后一段接在后面、总数相加,第二组原样留着', async () => {
  const S = await loadState(), half = { ok: true, results: hits(['A', 'B']), total: 60, next: PLACE, coverage: { phase: 'idle', complete: false, unsearchedSessions: 12 } };
  assert.deepEqual(S.sessionSearchFollowUp({ response: half, refreshAttempt: 1 }), { next: true, delayMs: 0, from: PLACE });
  const one = { ...S.nextSessionSearchState(null, half, 'ab'), related: { state: 'ready', results: [] } };
  assert.deepEqual(S.sessionSearchNotices(one), [{ key: 'session.searchHalfway', params: { count: 12 } }]);
  const rest = S.nextSessionSearchState(one, { ok: true, results: hits(['B', 'C']), total: 3, coverage: { phase: 'idle', complete: true } }, 'ab', { from: PLACE });
  assert.deepEqual([rest.results.map(r => r.id), rest.total, rest.next, rest.related.state], [['A', 'B', 'C'], 63, '', 'ready']);
  const again = S.nextSessionSearchState(rest, { ok: true, results: hits(['C']), total: 1, coverage: { phase: 'idle', complete: true } }, 'ab');
  assert.deepEqual([again.results.map(r => r.id), again.total], [['C'], 1], '整份再问的一发顶替,不相加');
});

test('[P] 说明:按状态互斥,只出一条主说明', async () => {
  const S = await loadState();
  const keys = state => S.sessionSearchNotices(state).map(item => item.key);
  assert.deepEqual(keys({ loading: true, results: hits(['A']), timedOut: true, coverage: pendingCoverage(10) }), ['session.searchPreparingCoverage'], '准备中(哪怕上一发超时),量得到进度就并进同一句');
  assert.deepEqual(S.sessionSearchNotices({ loading: true, results: hits(['A']), coverage: pendingCoverage(10) })[0].params, { indexed: 10, total: 100 });
  assert.deepEqual(keys({ loading: true, results: null }), ['session.searchPreparing'], '准备中、进度还量不到');
  assert.deepEqual(keys({ continuing: true, results: hits(['A']), coverage: pendingCoverage(16) }), ['session.searchPreparingCoverage'], '两发之间等下一发也是准备中');
  assert.deepEqual(keys({ lexicalPreview: true, results: [] }), ['session.searchPreviewEmpty']);
  assert.deepEqual(keys({ results: hits(['A']), timedOut: true, canResume: true, coverage: pendingCoverage(10) }), ['session.searchTimeoutPaused'], '超时已暂停(带上次覆盖率)');
  assert.deepEqual(S.sessionSearchNotices({ results: hits(['A']), timedOut: true, canResume: true, coverage: pendingCoverage(10) })[0].params, { indexed: 10, total: 100 });
  assert.deepEqual(keys(timeoutResponse()), ['session.searchProgressUnavailable'], '超时且量不到进度');
  assert.deepEqual(keys({ results: [], canResume: true, coverage: pendingCoverage(30) }), ['session.searchPartialResumable'], '部分覆盖可继续');
  assert.deepEqual(keys({ results: [], coverage: { ...pendingCoverage(30), phase: 'paused' } }), ['session.searchIndexPaused']);
  assert.deepEqual(keys({ results: [], coverage: { phase: 'complete', complete: true, sessions: 5, indexedSessions: 5, attachments: { unverifiedFullText: 2 } } }),
    ['session.searchCoverage', 'session.searchUnverifiedAttachments'], '完成(附件待验证只在完成档附上)');
  assert.deepEqual(keys({ results: [], error: 'server' }), ['session.searchFailedEmpty']);
  assert.deepEqual(keys({ results: hits(['A']), error: 'server' }), ['session.searchFailed']);
  assert.deepEqual(keys({ results: hits(['A']), error: 'server', coverage: pendingCoverage(32, 207) }), ['session.searchFailedCoverage'], '出错时带上保留下来的覆盖率');
  assert.deepEqual(keys({ results: [], lexicalPreview: true, continuing: true, coverage: { phase: 'complete', complete: true, sessions: 5, indexedSessions: 5 } }),
    ['session.searchPreviewEmpty'], '索引已完成的关键词预览暂无命中时，仍提示等待续查');
  assert.deepEqual(keys({}), []);
});

test('[L] 新键中英齐全;英文说明不超过两行', async () => {
  const S = await loadState();
  const used = new Set();
  const samples = [{ loading: true }, { loading: true, coverage: pendingCoverage(9999, 99999) }, { lexicalPreview: true, results: [] }, timeoutResponse(), { timedOut: true, coverage: pendingCoverage(9999, 9999) },
    { canResume: true, coverage: pendingCoverage(9999, 99999) }, { coverage: { ...pendingCoverage(9999, 99999), phase: 'paused' } }, { error: 'server' }, { error: 'server', results: hits(['A']) }, { error: 'server', results: hits(['A']), coverage: pendingCoverage(9999, 99999) },
    { coverage: { phase: 'complete', complete: true, sessions: 99999, indexedSessions: 99999 } }];
  for (const sample of samples) for (const item of S.sessionSearchNotices(sample)) {
    used.add(item.key);
    for (const [name, strings] of Object.entries(locales)) assert.equal(typeof strings[item.key], 'string', `${name} 有 ${item.key}`);
    const text = locales['en-US'][item.key].replace(/\{\{(\w+)\}\}/g, (_, key) => String((item.params || {})[key]));
    assert.ok(text.length <= 88, `英文「${item.key}」≤ 两行(约 44 字符一行):实 ${text.length} 字`);
  }
  assert.ok(used.size >= 8);
});

// ── [S] 真的请求流程 ─────────────────────────────────────────────────────────────
async function harness() {
  const { createSessionSearch } = await import(pathToFileURL(path.join(publicRoot, 'js/session-search.js')).href), S = await loadState();
  const input = { value: 'ab' }, timers = [], script = [], calls = [], relatedScript = [];
  let clock = 0, timerSeq = 0;
  const search = createSessionSearch({
    queryText: () => input.value, changed: () => {},
    api: async url => {
      const related = url.includes('part=related'); calls.push({ url, at: clock, related });
      const next = related ? relatedScript.shift() || { ok: true, state: 'ready', results: [] } : script.shift();
      if (!next) throw Object.assign(Error('script exhausted'), { status: 599 }); if (next.throw) throw next.throw; return next;
    },
    later: (fn, ms) => { const id = ++timerSeq; timers.push({ id, at: clock + ms, ms, fn }); return id; },
    dropLater: id => { const at = timers.findIndex(timer => timer.id === id); if (at >= 0) timers.splice(at, 1); },
  });
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  // 推进到下一个计时器并跑完它引出的异步链;返回那个计时器的等待毫秒数。
  async function tick() {
    timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const timer = timers.shift();
    if (!timer) return null;
    clock = timer.at; timer.fn(); await flush();
    return timer.ms;
  }
  const words = () => calls.filter(call => !call.related), state = () => search.current();
  const say = () => S.sessionSearchNotices(state()).map(item => String(locales['zh-CN'][item.key]).replace(/\{\{(\w+)\}\}/g, (_, name) => String((item.params || {})[name]))).join(' ');
  return { search, input, timers, script, relatedScript, calls, words, tick, flush, state, say, t: (key, params = {}) => String(locales['zh-CN'][key]).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name])) };
}
const ids = state => (state.results || []).map(row => row.id);

test('[S] 真状态机:超时不清空、退避后停在「继续搜索」、说明单一;续搜与 5xx 不清空;换词重置', async () => {
  const h = await harness();
  h.script.push({ ok: true, query: 'ab', results: hits(['A', 'B']), coverage: pendingCoverage(10) });
  for (let n = 0; n < 5; n++) h.script.push(timeoutResponse(1));
  h.search.schedule();
  assert.equal(await h.tick(), 200, '去抖 200 ms');
  assert.deepEqual(ids(h.state()), ['A', 'B'], '第一发结果到手');
  const waits = [];
  for (let n = 0; n < 12 && h.timers.length; n++) {
    const ms = await h.tick();
    if (ms) waits.push(ms);
    assert.deepEqual(ids(h.state()), ['A', 'B'], `第 ${n + 1} 次推进后结果仍在(超时空回包不覆盖)`);
  }
  assert.deepEqual(waits, [500, 500, 1000, 2000, 4000], '续搜间隔:常规 0.5 s,之后连续超时退避 0.5 → 1 → 2 → 4 s');
  assert.equal(h.words().length, 6, '第 5 次超时后不再发请求(修前每 0.5 s 一发,最多 127 次)');
  assert.equal(h.timers.length, 0, '停下:没有在等的续搜');
  assert.equal(h.state().canResume, true, '「继续搜索」露出来');
  assert.equal(h.say(), h.t('session.searchTimeoutPaused', { indexed: 10, total: 100 }), '说明只有一句「超时已暂停」,带上次覆盖率');

  // 按「继续搜索」:续搜期间结果仍在、按钮收起;这一发 5xx 也不清空,并给人话。
  h.script.push({ throw: Object.assign(Error('internal'), { status: 500 }) });
  h.search.resume();
  assert.deepEqual(ids(h.state()), ['A', 'B'], '按下「继续搜索」那一刻结果仍在');
  assert.ok(h.state().loading && !h.state().canResume, '续搜在飞时按钮收起');
  await h.tick();
  assert.equal(h.words().length, 7);
  assert.ok(!/preview=1/.test(h.words()[6].url), '继续搜索走非预览');
  assert.deepEqual(ids(h.state()), ['A', 'B'], '5xx 不清空已有结果');
  assert.equal(h.say(), h.t('session.searchFailedCoverage', { indexed: 10, total: 100 }), '5xx 给可理解的说明(带保留下来的覆盖率)');
  assert.equal(h.state().canResume, true, '5xx 之后可以重试');

  // 换查询词:整份重置(不借旧结果、不带旧计数)。
  h.input.value = 'cd';
  h.script.push(timeoutResponse(0));
  h.search.schedule();
  assert.equal(h.state().results, null, '新词起步没有旧结果');
  await h.tick();
  assert.deepEqual(ids(h.state()), [], '新词的超时空回包就是空');
  assert.equal(h.state().timeouts, 1, '新词的超时计数从 1 起');
  assert.equal(h.say(), h.t('session.searchProgressUnavailable'));
});

test('[S] a changed destination gets one fresh continuation without dropping earlier hits', async () => {
  const err = Object.assign(Error(JSON.stringify({ error: { code:'session_search.destination_changed' } })), { status:409 });
  const first = { ok:true, lexicalPreview:true, results:hits(['A']), coverage:pendingCoverage(10) };
  for (const failTwice of [true, false]) {
    const h = await harness();
    h.script.push(first, { throw:err }, failTwice ? { throw:err } : { ok:true, results:hits(['B']), coverage:{ complete:true } });
    h.search.schedule();
    for (let i=0; i<10 && h.timers.length; i++) {
      await h.tick();
      if (h.words().length===2) {
        assert.deepEqual(ids(h.state()), ['A']);
        assert.ok(!h.state().error);
      }
    }
    assert.equal(h.words().length,3);
    assert.ok(h.words().slice(1).every(call => !call.url.includes('preview=1')));
    assert.deepEqual(ids(h.state()), [failTwice ? 'A' : 'B']);
    assert.equal(h.state().failed,failTwice);
  }
  const S=await loadState();
  assert.equal(S.sessionSearchRestartable({ status:403, code:'session_search.destination_changed' }),false);
  assert.equal(S.sessionSearchRestartable({ status:409, code:'another_service.changed' }),false);
  const old=S.nextSessionSearchState(null,first,'ab');
  const stale={ ok:true, partial:true, reason:'index_changed', results:[] };
  assert.deepEqual(ids(S.nextSessionSearchState(old,stale,'ab')), ['A']);
  assert.deepEqual(ids(S.nextSessionSearchState(old,stale,'cd')), []);
});

test('[S] 第二组:等第一组给出完整的一发才问,慢、失败都不碰第一组;模型在加载就隔几秒再问', async () => {
  const h = await harness(), done = { phase: 'idle', complete: true, sessions: 5, indexedSessions: 5, pendingSessions: 0 };
  h.script.push({ ok: true, lexicalPreview: true, results: hits(['A']), total: 1, coverage: done }, { ok: true, results: hits(['A']), total: 1, coverage: done });
  h.relatedScript.push({ ok: true, state: 'loading', results: [] }, { throw: Object.assign(Error('x'), { status: 500 }) });
  h.search.schedule(); await h.tick();
  assert.deepEqual(h.calls.map(call => call.related), [false], '首屏那一发之后还不问');
  assert.equal(await h.tick(), 500); await h.tick(); assert.deepEqual(h.calls.map(call => call.related), [false, false, true]);
  assert.equal(h.state().related.state, 'loading'); assert.deepEqual(ids(h.state()), ['A']);
  assert.equal(await h.tick(), 3000); assert.equal(h.state().related.state, 'unavailable'); assert.deepEqual(ids(h.state()), ['A']); assert.equal(h.state().failed, false); assert.equal(h.timers.length, 0);
  // 换了词:在飞的那一发回来也不算。
  let answer; const slow = await harness(); slow.script.push({ ok: true, results: hits(['A']), coverage: done }); slow.relatedScript.push(new Promise(resolve => { answer = resolve; }));
  slow.search.schedule({ continueIndex: true }); await slow.tick(); slow.input.value = ''; slow.search.schedule(); answer({ ok: true, state: 'ready', results: hits(['Z']) }); await slow.flush();
  assert.equal(slow.state().related, undefined); assert.equal(slow.state().results, null);
});

test('[G] 两组各有谁:第二组不与第一组重复,两种猜测轮流排;左栏自己认出来的名字也算第一组', async () => {
  const S = await loadState(), near = ids => ids.map(id => ({ id, match: 'related' })), some = ids => ids.map(id => ({ id, match: 'some' }));
  const state = { results: hits(['A', 'B']), total: 2, some: some(['S1', 'B', 'S2']), related: { state: 'ready', results: near(['N1', 'A', 'N2', 'S1', 'N3']) } };
  const out = S.searchSections(state, ['B', 'Named', 'N3']);
  assert.deepEqual(out.words.map(row => row.id), ['A', 'B', 'Named', 'N3']); assert.equal(out.total, 4);
  assert.deepEqual(out.related.map(row => row.id), ['N1', 'S1', 'N2', 'S2']);
  assert.equal(S.searchSections({ results: hits(['A']), total: 80 }, []).total, 80);
  assert.deepEqual(S.searchSections({ results: null }, ['X']).words.map(row => row.id), ['X'], '后端没回来或关着时,仍按名字列');
  // 一整句问话:服务端点了名的(只沾几个词、意思不近)不列;第二组还没回来时这些行先不出现,免得画出来又没了。
  const listed = more => S.searchSections({ results: [], some: some(['S1', 'S2']), asks: true, ...more }).related.map(row => row.id);
  assert.deepEqual(listed({ related: { state: 'ready', results: near(['N1']), far: ['S1'] } }), ['N1', 'S2']); assert.deepEqual(listed({ related: { state: 'ready', results: [], far: ['S1', 'S2'] } }), []);
  assert.deepEqual(listed({ related: { state: 'asking', results: [] } }), []); assert.deepEqual(listed({ asks: false, related: { state: 'asking', results: [] } }), ['S1', 'S2'], '几个词的搜索当场就列');
  for (const state of ['loading', 'off', 'unavailable', 'timeout', 'paused']) assert.deepEqual(listed({ related: { state, results: [] } }), ['S1', 'S2'], state); assert.deepEqual(listed({}), ['S1', 'S2']);
  assert.equal(S.nextSessionSearchState(null, { ok: true, results: [], some: some(['S1']), asks: true }, 'q').asks, true);
  // 工具那一面(服务端 13ao)是同一条规则。
  const server = require('node:vm').runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/13ao-session-related.js'), 'utf8') + '\nSessionPassages.mix;', { require, Buffer, Intl });
  for (const [a, b, limit] of [[near(['1', '2', '3']), some(['4', '2']), 4], [[], some(['4', '5']), 1], [near(['1']), [], 5], [near(['1', '2', '3', '4', '5', '6']), some(['1', '9']), 5]]) assert.deepEqual(JSON.parse(JSON.stringify(server(a, b, limit))), S.mixRelated(a, b, limit));
});

test('[G] 标题下那一句:「没有」只在全读过之后说;第二组空着时说为什么,有结果时先说这是猜测', async () => {
  const S = await loadState(), done = { complete: true, sessions: 5, indexedSessions: 5, pendingSessions: 0 }, key = value => value && value.key;
  assert.equal(key(S.wordsNotice({ results: [], coverage: done })), 'session.searchWordsNone');
  for (const state of [{ results: null, loading: true }, { results: [], coverage: done, lexicalPreview: true }]) assert.equal(key(S.wordsNotice(state)), 'session.searchWordsLooking');
  for (const [state, count] of [[{ results: [], coverage: { ...done, complete: false, pendingSessions: 7 } }, 7], [{ results: [], coverage: { ...done, complete: false, unsearchedSessions: 4 } }, 4], [{ results: [], coverage: done, skippedActive: 2 }, 2]]) assert.deepEqual(S.wordsNotice(state), { key: 'session.searchWordsNoneYet', params: { count } });
  const full = { prepared: 5, sessions: 5 }, part = { prepared: 2, sessions: 5 };
  assert.equal(key(S.relatedNotice({ state: 'ready', count: full }, 3)), 'session.relatedGuess'); assert.equal(key(S.relatedNotice({ state: 'ready', count: part }, 3)), 'session.relatedPartial');
  assert.equal(key(S.relatedNotice({ state: 'code' }, 2)), 'session.relatedCodeRows', '搜编号时没有按意思比过,不能说「意思相近」'); for (const strings of Object.values(locales)) for (const one of ['session.relatedCodeRows', 'session.relatedCodeMany']) assert.equal(typeof strings[one], 'string');
  assert.deepEqual(S.relatedNotice({ state: 'code' }, 0, 400), { key: 'session.relatedCodeMany', params: { count: 400 } }, '写着编号的线程很多,只是没列'); assert.equal(key(S.relatedNotice({ state: 'code' }, 0, 0)), 'session.relatedCode');
  // 列出了几行时，没列出的那些也要说有多少个（里面可能就有另一种语言的答案）；不管第二组这时是什么状态。
  for (const related of [{ state: 'code' }, { state: 'asking' }, { state: 'unavailable' }, undefined]) assert.deepEqual(S.relatedNotice(related, 1, 31), { key: 'session.relatedCodeRowsMore', params: { count: 31 } });
  assert.deepEqual(S.relatedNotice({ state: 'unavailable' }, 0, 31), { key: 'session.relatedCodeMany', params: { count: 31 } });
  for (const strings of Object.values(locales)) for (const one of ['session.relatedCodeRowsMore', 'session.relatedCodeMany']) assert.match(strings[one], /\{\{count\}\}.*(other words|其他词)/);
  assert.equal(S.nextSessionSearchState(S.nextSessionSearchState(null, { ok: true, results: [], codeOnly: 12, next: 'n' }, 'q'), { ok: true, results: [], codeOnly: 5 }, 'q', { from: 'n' }).codeOnly, 17);
  assert.equal(key(S.relatedNotice({ state: 'ready', count: full }, 0)), 'session.relatedNone'); assert.equal(key(S.relatedNotice({ state: 'ready', count: part }, 0)), 'session.relatedNoneYet');
  assert.equal(key(S.relatedNotice({ state: 'asking' }, 0)), 'session.relatedAsking'); assert.equal(key(S.relatedNotice({ state: 'off' }, 2)), 'session.relatedGuess', '只有「含其中几个词」的那几条时也是猜测');
  const said = new Set();
  for (const state of ['code', 'loading', 'off', 'paused', 'unavailable', 'timeout']) { const one = key(S.relatedNotice({ state }, 0)); said.add(one); for (const [name, strings] of Object.entries(locales)) assert.equal(typeof strings[one], 'string', name + ' ' + one); }
  assert.equal(said.size, 6);
  // 没有一句说「找到了」或把猜测说成答案。
  for (const [name, strings] of Object.entries(locales)) for (const [one, text] of Object.entries(strings)) if (one.startsWith('session.related')) assert.doesNotMatch(text, /找到|答案是|\bfound\b|answer is/i, name + ' ' + one);
});

test('[P] 接着搜时:途中刚写过的只在没见过时加一;服务端改搜整库时总数以它为准;太长没读完的一直记着', async () => {
  const S = await loadState(), one = S.nextSessionSearchState(null, { ok: true, results: hits(['A', 'B']), total: 2, next: PLACE, coverage: { complete: false, unsearchedSessions: 3, cutShort: 1 } }, 'ab');
  const moved = S.nextSessionSearchState(one, { ok: true, results: [...hits(['C']), { id: 'A', moved: true }, { id: 'N', moved: true }], total: 1, coverage: { complete: true } }, 'ab', { from: PLACE });
  assert.deepEqual([moved.results.map(row => row.id), moved.total, moved.cutShort, moved.next], [['A', 'B', 'C', 'N'], 4, 1, '']);
  const whole = S.nextSessionSearchState(one, { ok: true, whole: true, results: hits(['B', 'C', 'A']), total: 3, coverage: { complete: true } }, 'ab', { from: PLACE });
  assert.deepEqual([whole.results.map(row => row.id), whole.total], [['A', 'B', 'C'], 3]);
  assert.deepEqual(S.sessionSearchFollowUp({ response: { ok: true, results: [], coverage: { complete: false, pendingSessions: 0, unsearchedSessions: 2 } }, refreshAttempt: 2 }), { next: false, resume: true }, '没搜到的还在,按钮就在');
});

test('[G] 第一组空着时不说假话:关着、出错、太短、行还没取来、只读了一部分,各有各的说法', async () => {
  const S = await loadState(), key = (state, hidden) => S.wordsNotice(state, hidden).key, done = { results: [], loading: false, coverage: { complete: true, pendingSessions: 0 } };
  assert.equal(key({ query: 'abc', ...done }), 'session.searchWordsNone');
  assert.equal(key({ query: 'abc', results: null, loading: false, failed: true }), 'session.searchWordsNames'); assert.equal(key({ query: 'abc', results: [], loading: false, failed: true, error: 'server' }), 'session.searchWordsNames');
  assert.equal(key({ query: 'a', results: null, loading: false, failed: false }), 'session.searchWordsShort'); assert.equal(key({ query: 'abc', results: null, loading: true }), 'session.searchWordsLooking');
  assert.deepEqual(S.wordsNotice({ query: 'abc', ...done }, 3), { key: 'session.searchWordsRows', params: { count: 3 } });
  assert.deepEqual(S.wordsNotice({ query: 'abc', ...done, cutShort: 1 }), { key: 'session.searchWordsNoneYet', params: { count: 1 } });
  assert.equal(S.relatedNotice({ state: 'ready', results: [], count: { sessions: 3, prepared: 3, above: 2 } }, 0).key, 'session.relatedAbove');
  // 80 条标题命中:服务端数了 80、给了 50 行,左栏按名字又认出其余 30 条。总数还是 80。
  const ids = Array.from({ length: 80 }, (_, n) => 'T' + n); assert.equal(S.searchSections({ results: hits(ids.slice(0, 50)), total: 80 }, ids).total, 80);
  assert.equal(S.searchSections({ results: hits(['A']), total: 1 }, ['A', 'B']).total, 2);
});

test('[P] 等着重读的那条命中先留在原处,别的照新的一发:删掉的、不再含这些词的当场就不在了', async () => {
  const S = await loadState(), ids = state => state.results.map(row => row.id), coverage = { phase: 'idle', complete: false, sessions: 208, indexedSessions: 160, pendingSessions: 48 };
  const answer = (names, more = {}) => ({ ok: true, results: hits(names), total: names.length, coverage, ...more });
  const first = S.nextSessionSearchState(null, answer(['A', 'B', 'C'], { lexicalPreview: true, some: hits(['H', 'G']) }), 'ab');
  const less = S.nextSessionSearchState(first, answer(['N', 'A'], { rereading: ['B', 'H', 'never seen'] }), 'ab');
  assert.deepEqual([ids(less), less.total], [['N', 'A', 'B'], 3], 'B 刚被写过,跟在 A 后面;C 没有点名,不留'); assert.equal(less.results[2], first.results[1], '还是同一条,左栏那一行不重画'); assert.deepEqual(less.some.map(row => row.id), ['H']);
  assert.deepEqual(ids(S.nextSessionSearchState(first, answer(['N1', 'N2', 'B'], { rereading: ['A'] }), 'ab')), ['N1', 'N2', 'A', 'B'], '前面没有还在的,就排在原来后面那一行的前面');
  assert.deepEqual([ids(S.nextSessionSearchState(first, answer([], { rereading: ['A', 'B', 'C'] }), 'ab')), ids(S.nextSessionSearchState(first, answer([]), 'ab'))], [['A', 'B', 'C'], []]);
  const again = S.nextSessionSearchState(less, answer(['B', 'A']), 'ab'); assert.deepEqual([ids(again), again.total, again.some], [['B', 'A'], 2, []], '重读过了:以新的为准');
  assert.deepEqual(ids(S.nextSessionSearchState(first, answer(['Z'], { rereading: ['A'] }), 'other words')), ['Z'], '换了词就是新的一份');
  assert.equal(S.nextSessionSearchState(first, answer(['A', 'C'], { total: 80, rereading: ['B'] }), 'ab').total, 81);
});

test('[P] 分几段搜完的库再问一轮:还没搜到的那一段里的命中先不动,总数不重复算', async () => {
  const S = await loadState(), part = (names, more = {}) => ({ ok: true, results: hits(names), total: names.length, coverage: { complete: !more.next, pendingSessions: 0, ...(more.next ? { unsearchedSessions: 5 } : {}) }, ...more }), seen = state => [state.results.map(row => row.id), state.total];
  let state = S.nextSessionSearchState(null, part(['A'], { next: PLACE }), 'ab'); state = S.nextSessionSearchState(state, part(['B', 'C']), 'ab', { from: PLACE }); assert.deepEqual(seen(state), [['A', 'B', 'C'], 3]);
  state = S.nextSessionSearchState(state, part(['A'], { next: PLACE }), 'ab'); assert.deepEqual(seen(state), [['A', 'B', 'C'], 3], '第二轮的第一段');
  assert.equal(S.nextSessionSearchState(state, part(['Z'], { next: PLACE, total: 80 }), 'ab').total, 80, '服务端数的比给的行多:留着的可能已经在里面,不再加');
  state = S.nextSessionSearchState(state, part(['B']), 'ab', { from: PLACE }); assert.deepEqual(seen(state), [['A', 'B'], 2], 'C 这一轮真的没有了');
  // 途中超时、出错,再来一发好的:不丢也不多。
  const slow = S.nextSessionSearchState(state, { ok: true, results: [], reason: 'deadline', coverage: { phase: 'timeout' } }, 'ab'); assert.deepEqual(seen(slow), [['A', 'B'], 2]);
  assert.deepEqual(seen(S.nextSessionSearchState(S.failedSessionSearchState(slow, 'ab', { status: 500 }), part(['A', 'B']), 'ab')), [['A', 'B'], 2]);
  assert.deepEqual(seen(S.nextSessionSearchState(S.nextSessionSearchState(state, part(['A'], { next: PLACE }), 'ab'), part(['B', 'A', 'D'], { whole: true }), 'ab', { from: PLACE })), [['A', 'B', 'D'], 3], '中途改搜整库');
});

test('[D] 删掉的线程不算命中:两组都不列,总数减去它,「行还没取来」不拿它凑数', async () => {
  const S = await loadState(), gone = new Set(['B', 'N1', 'Named']), done = { loading: false, coverage: { complete: true, pendingSessions: 0 } };
  const state = { results: hits(['A', 'B', 'C']), total: 3, some: hits(['S1', 'B']), related: { state: 'ready', results: hits(['N1', 'N2']) } }, out = S.searchSections(state, ['Named', 'Other'], gone);
  assert.deepEqual([out.words.map(row => row.id), out.total, out.related.map(row => row.id)], [['A', 'C', 'Other'], 3, ['N2', 'S1']]);
  assert.equal(S.searchSections({ results: hits(['A', 'B']), total: 80 }, [], gone).total, 79, '服务端数的比给出的行多时,也减去它');
  const last = S.searchSections({ query: 'abc', results: hits(['B']), total: 1, ...done }, [], gone);
  assert.deepEqual([last.total, S.wordsNotice({ query: 'abc', results: hits(['B']), total: 1, ...done }, last.words.length)], [0, { key: 'session.searchWordsNone' }]);
});

test('[D] 删掉的线程也不算「没读完」:服务端点名的减去它,别的照旧算;连同两段拼起来的一轮和超时留下的那一份', async () => {
  const S = await loadState(), { railSearchFilter } = await import(pathToFileURL(path.join(publicRoot, 'js/rail-search.js')).href), pending = (n, more = {}) => ({ complete: false, sessions: 9, indexedSessions: 9 - n, pendingSessions: n, ...more });
  const says = (state, ...gone) => { const filter = railSearchFilter('abc', { ...state, loading: false }, [], () => new Set(gone)); return [filter.sections.words.length, S.wordsNotice(filter.state, 0, filter.gone).key.replace('session.searchWords', ''), S.wordsNotice(filter.state, 0, filter.gone).params?.count]; };
  const answer = (ids, coverage, more = {}) => ({ ok: true, results: hits(ids), total: ids.length, coverage, ...more });
  const fresh = S.nextSessionSearchState(null, answer(['New'], pending(1), { waiting: ['New'] }), 'abc');
  assert.deepEqual(says(fresh, 'New'), [0, 'None', undefined], '标题命中、正文还没读的那一条删掉了:不剩没读完的'); assert.deepEqual(says(fresh, 'Else'), [1, 'NoneYet', 1]);
  const two = S.nextSessionSearchState(null, answer(['New'], pending(2), { waiting: ['New', 'Other'] }), 'abc'); assert.deepEqual(says(two, 'New'), [0, 'NoneYet', 1], '另一条真的没读');
  // 刚写过、留在原处等重读的那一行;正在运行、没有搜的那一条。
  const kept = S.nextSessionSearchState(S.nextSessionSearchState(null, answer(['A'], pending(0)), 'abc'), answer([], pending(1), { rereading: ['A'], waiting: ['A'] }), 'abc'); assert.deepEqual(says(kept, 'A'), [0, 'None', undefined]);
  assert.deepEqual(says(S.nextSessionSearchState(null, answer([], pending(0), { skippedActive: 1, rereading: ['Run'], waiting: ['Run'] }), 'abc'), 'Run'), [0, 'None', undefined]);
  // 太长、只读了一部分的:在哪一段里遇到都记着。它删掉以后就不算了;别的一段里等着的不拿来抵。
  const first = S.nextSessionSearchState(null, answer([], pending(1, { unsearchedSessions: 4, cutShort: 1 }), { next: PLACE, cut: 'Long', waiting: ['Soon'] }), 'abc'), round = S.nextSessionSearchState(first, answer([], pending(0)), 'abc', { from: PLACE });
  assert.deepEqual([says(round), says(round, 'Long'), says(round, 'Soon')], [[0, 'NoneYet', 1], [0, 'None', undefined], [0, 'NoneYet', 1]]);
  const slow = S.nextSessionSearchState(fresh, { ok: true, results: [], reason: 'deadline', coverage: { phase: 'timeout' } }, 'abc'); assert.equal(S.wordsNotice({ ...slow, timedOut: false }, 0, new Set(['New'])).key, 'session.searchWordsNone', '超时留下的是上一份的数,名单也是上一份的');
  assert.equal(S.wordsNotice({ ...S.failedSessionSearchState(fresh, 'abc', { status: 500 }), failed: false, canResume: false }, 0, new Set(['New'])).key, 'session.searchWordsNone');
  // 数和名单一起留、一起换:正在运行的那条删掉了,不许拿它去抵另一条真的没读的。
  const both = S.nextSessionSearchState(null, answer(['A'], pending(1), { skippedActive: 1, waiting: ['Run', 'P'] }), 'abc'), moved = { ok: true, results: [], partial: true, reason: 'index_changed', coverage: { phase: 'pending' } };
  for (const [name, state] of [['顶掉', S.nextSessionSearchState(both, moved, 'abc')], ['超时', { ...S.nextSessionSearchState(both, { ok: true, results: [], reason: 'deadline', coverage: { phase: 'timeout' } }, 'abc'), timedOut: false }], ['出错', { ...S.failedSessionSearchState(both, 'abc', { status: 500 }), failed: false, canResume: false }]])
    assert.deepEqual([says(state, 'A', 'Run'), says(state, 'A', 'Run', 'P')], [[0, 'NoneYet', 1], [0, 'None', undefined]], name);
  // 最后一步没来得及做完:服务端没有给数,点了名要留行的那些不拿来抵。
  assert.deepEqual(says(S.nextSessionSearchState(null, { ok: true, results: [], partial: true, coverage: { phase: 'idle', pendingSessions: null, complete: false }, skippedActive: 1, rereading: ['S'] }, 'abc'), 'S'), [0, 'NoneYet', 1]);
});

test('[D] 命中的行按 id 补取一次:没回来的那条是删掉了;没取到(断网)不等于没有,隔一会儿再取', async () => {
  const { createHitRows, railSearchFilter } = await import(pathToFileURL(path.join(publicRoot, 'js/rail-search.js')).href), asked = [], answers = [];
  let clock = 0, painted = 0, held = ['A'], timers = [];
  const rows = createHitRows({ held: () => new Set(held), now: () => clock, later: run => timers.push(run), repaint: () => { painted += 1; },
    fetchRows: query => { asked.push(decodeURIComponent(query.split('=')[1])); return answers.shift(); } });
  const answer = ids => Promise.resolve({ ok: true, json: async () => ({ missions: ids.map(sessionId => ({ sessionId })) }) }), settle = () => new Promise(resolve => setImmediate(resolve));
  const paint = async () => { const filter = railSearchFilter('abc', { query: 'abc', results: hits(['A', 'B', 'C']), total: 3 }, [], rows.gone); rows.load(filter); await settle(); return [...filter.ids].join(); };
  answers.push(answer(['C']));
  assert.equal(await paint(), 'A,B,C', '还在取的时候三条都算'); assert.deepEqual(asked, ['B,C']); assert.equal(painted, 1);
  assert.equal(await paint(), 'A,C', 'B 取过了、没有:它已经删了'); assert.equal(await paint(), 'A,C'); assert.deepEqual(asked, ['B,C'], '同一组只取一次');
  // 别的窗口删了 C,它不在左栏那一页里:左栏的行一变就再核一次,但不追着问。
  rows.changed(); clock = 5000; await paint(); assert.equal(asked.length, 1); clock = 11000; answers.push(answer([])); await paint(); assert.deepEqual(asked, ['B,C', 'C']);
  assert.equal(await paint(), 'A'); assert.equal(rows.has('C'), false);
  // 左栏那一页里又有了(先前只是还没建好卡片):照样算。
  held = ['A', 'B']; assert.equal(await paint(), 'A,B');
  // 在这个窗口里删掉。
  rows.drop('A'); held = ['B']; assert.equal(await paint(), 'B');
  // 断网。
  held = []; rows.load(null); asked.length = 0; answers.push(Promise.reject(new Error('offline')), Promise.resolve({ ok: false }), answer(['A', 'B', 'C']));
  assert.equal(await paint(), 'A,B,C'); clock += 1000; assert.equal(await paint(), 'A,B,C', '没取到不等于没有'); assert.equal(asked.length, 1);
  painted = 0; assert.equal(timers.length, 1); timers.shift()(); assert.equal(painted, 1, '没有别的事让左栏重画，也会再试');
  clock += 3000; await paint(); clock += 4000; await paint(); assert.equal(asked.length, 3); assert.equal(await paint(), 'A,B,C'); assert.equal(rows.rows().length, 3);
});

test('W22 a continuation cursor does not imply an automatic retry', async () => {
  const S = await loadState(), response = { next: 'more', coverage: { unsearchedSessions: 1 } };
  const step = S.sessionSearchFollowUp({ response, refreshAttempt: S.SESSION_SEARCH_MAX_REFRESH });
  assert.equal(step.next, false);
  assert.deepEqual(S.sessionSearchNotices({ ...response, canResume: step.resume }), [{ key: 'session.searchStopped', params: { count: 1 } }]);
});
