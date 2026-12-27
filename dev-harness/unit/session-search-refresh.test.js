'use strict';
// The request flow of the search field (public/js/session-search.js): when it goes on by itself, and when it stops.
const { test } = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const load = () => import(require('node:url').pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/session-search.js')).href);
async function fixture(responses) {
  const { createSessionSearch } = await load(), input = { value: 'resume interrupted downloads' }, timers = new Map(); let timerId = 0, requests = 0; const urls = [];
  const search = createSessionSearch({ queryText: () => input.value, changed() {}, later(run) { timers.set(++timerId, run); return timerId; }, dropLater(id) { timers.delete(id); },
    async api(url) { if (url.includes('part=related')) return { ok: true, state: 'ready', results: [] }; urls.push(url); const result = responses[Math.min(requests++, responses.length - 1)]; return typeof result === 'function' ? result() : result; } });
  return { search, input, timers, urls, requests: () => requests, async tick() { assert.ok(timers.size); const [id, run] = timers.entries().next().value; timers.delete(id); await run(); } };
}
const pending = (indexed, phase = 'idle') => ({ phase, complete: false, sessions: 400, indexedSessions: indexed, pendingSessions: 400 - indexed });

// Run the UI consumer and scheduler together. Only the index and its catalogue are in memory.
async function searchPasses(cut, t) {
  const { functionBlock } = require('../lib/source-slice');
  const src = require('node:fs').readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/13as-session-fulltext-consumers.js'), 'utf8');
  const passes = [];
  const searchOnce = Function('passes', 'cut', `
    const local = { getStore() {} }, current = () => ({ kind:'ui', threadSearch:true, config:{}, startedAt:0 });
    const metas = Array.from({length:12}, (_, i) => ({ id: 's' + i.toString(16) }));
    const metadata = () => metas, newestFirst = () => 0, writtenAt = () => '';
    const SearchWords = { plan: () => ({ codes: [] }), wholeQuestion: () => false };
    const headMatch = () => ({ shown: [] }), relatedMetadata = (_, id, meta) => meta;
    const prove = () => {}, scope = () => ({}), unreadNames = () => ({});
    const index = {
      mutationState: () => ({}), revalidate: () => ({ changed:0 }), backgroundKick() {},
      literalOf: found => found,
      search(q, token, limit, { order, hints, previewHints }) {
        passes.push(order[0]);
        const stop = cut && order[0] === 's0' ? 4 : order.length;
        const literal = order.slice(0, stop);
        const results = literal.map(id => ({ match:'words', reference:{ session:{ id } } }));
        if (cut && order[0] === 's0' && hints && (!previewHints || previewHints(stop, literal))) results.push({ match:'some', reference:{ session:{ id:'hint' } } });
        return { results, literal, stoppedAt: order[stop] ?? null, coverage: { complete: stop === order.length, pendingSessions:0 } };
      }
    };
    ${functionBlock(src, 'partFrom')}
    ${functionBlock(src, 'searchOnce')}
    return searchOnce;
  `)(passes, cut);
  const { createSessionSearch } = await load(), timers = [], related = [];
  let now = 0;
  const search = createSessionSearch({ queryText: () => 'budget', changed() {}, dropLater() {},
    later(run, ms) { timers.push(() => { now += ms; return run(); }); },
    async api(url) {
      const args = new URL(url, 'http://local').searchParams;
      if (args.has('part')) { related.push(now); return { ok:true, results:[], state:'ready' }; }
      return searchOnce('budget', 50, () => {}, 10000, null, { quick:args.has('preview'), from:args.get('from') });
    } });
  search.schedule();
  while (timers.length && passes.length < 4) await timers.shift()();
  assert.equal(search.current().results.length, 12);
  t.diagnostic(JSON.stringify({ passes, relatedAt: related }));
  return { passes, related: related.length, hints: search.current().some.map(row => row.id) };
}
test('complete literal hits ask for related rows without a second scan', async t => {
  assert.deepEqual(await searchPasses(false, t), { passes:['s0'], related:1, hints:[] });
});
test('a cut preview keeps hints and continues at the first unsearched row', async t => {
  assert.deepEqual(await searchPasses(true, t), { passes:['s0','s4'], related:1, hints:['hint'] });
});
test('goes on while the index grows, and stops without progress or when the text changed', async () => {
  const same = { ok: true, results: [{ id: 'hit' }], coverage: pending(20) }, capped = await fixture([same]); capped.search.schedule();
  while (capped.timers.size) await capped.tick();
  assert.equal(capped.requests(), 2);
  const changed = await fixture([same]); changed.search.schedule(); await changed.tick();
  changed.input.value = 'different topic'; await changed.tick(); assert.equal(changed.timers.size, 0); assert.equal(changed.requests(), 1);
});
test('clearing the text invalidates an answer that is still on its way', async () => {
  let resolve; const f = await fixture([() => new Promise(done => { resolve = done; })]); f.search.schedule();
  const running = f.tick(); f.input.value = ''; f.search.schedule();
  resolve({ ok: true, results: [{ id: 'hit' }], coverage: pending(20) }); await running;
  assert.equal(f.search.current().query, ''); assert.equal(f.search.current().results, null); assert.equal(f.timers.size, 0);
});
test('a growing index is asked again, a paused or disabled one is not', async () => {
  for (const phase of ['timeout', 'pending', 'building', 'idle', 'paused', 'disabled']) {
    const f = await fixture([{ ok: true, results: [], coverage: { phase, complete: false, indexedSessions: phase === 'timeout' ? null : 4, pendingSessions: 207 } }]);
    f.search.schedule(); await f.tick();
    assert.equal(f.timers.size, ['pending', 'building', 'idle'].includes(phase) ? 1 : 0, phase);
    if (phase === 'timeout') assert.equal(f.search.current().canResume, true);
  }
});
test('the quick first answer is not the last word, also when the index is paused: the whole library is searched, then the second group', async () => {
  const { wordsNotice } = await import(require('node:url').pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/session-search-state.js')).href);
  const paused = more => ({ phase: 'paused', sessions: 9, indexedSessions: 9, pendingSessions: 0, complete: true, ...more });
  const f = await fixture([{ ok: true, lexicalPreview: true, results: [], total: 0, next: 'p~q~r', coverage: paused({ complete: false, indexedSessions: 3, unsearchedSessions: 6 }) },
    { ok: true, results: [], total: 0, next: 'x~y~z', coverage: paused({ complete: false, indexedSessions: 5, unsearchedSessions: 4 }) }, { ok: true, results: [], total: 0, coverage: paused() }]);
  f.search.schedule(); while (f.timers.size) await f.tick();
  assert.deepEqual(f.urls.map(url => [url.includes('preview=1'), (/from=([^&]*)/.exec(url) || [])[1]]), [[true, undefined], [false, undefined], [false, 'x~y~z']]);
  const state = f.search.current(); assert.equal(wordsNotice(state).key, 'session.searchWordsNone', 'and not "looking" for ever'); assert.equal(state.related.state, 'ready');
});
test('one search reaches a match in the last slice of a 400-thread catalog', async () => {
  const replies = Array.from({ length: 100 }, (_, i) => ({ ok: true, results: i === 99 ? [{ id: 'last' }] : [], coverage: { ...pending(4 * (i + 1)), complete: i === 99 } }));
  const f = await fixture(replies); f.search.schedule();
  while (f.timers.size) await f.tick();
  assert.equal(f.requests(), 100); assert.equal(f.search.current().results[0].id, 'last');
});
test('time ran out in the middle: the next request asks for the rest at once', async () => {
  const f = await fixture([{ ok: true, results: [{ id: 'a' }], total: 1, next: '2026-01-02T00:00:00.000Z~b~', coverage: { phase: 'idle', complete: false, unsearchedSessions: 9 } }, { ok: true, results: [{ id: 'b' }], total: 1, coverage: { phase: 'idle', complete: true } }]);
  f.search.schedule({ continueIndex: true }); while (f.timers.size) await f.tick();
  assert.match(f.urls[1], /&from=2026-01-02T00%3A00%3A00\.000Z~b~$/); assert.deepEqual(f.search.current().results.map(row => row.id), ['a', 'b']); assert.equal(f.search.current().total, 2); assert.equal(f.timers.size, 0);
});
test('"go on searching" asks the second group again: the request that it stopped never comes back', async () => {
  const { createSessionSearch } = await load(), timers = new Map(), related = []; let id = 0, state = 'loading';
  const search = createSessionSearch({ queryText: () => 'green lamp', changed() {}, later(run) { timers.set(++id, run); return id; }, dropLater(one) { timers.delete(one); },
    async api(url, { signal } = {}) { if (!url.includes('part=related')) return { ok: true, results: [], total: 0, coverage: { phase: 'timeout', complete: false }, reason: 'deadline' };
      if (related.push(url) === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('stopped')))); return { ok: true, state, results: [] }; } });
  const run = async () => { const [one, work] = timers.entries().next().value; timers.delete(one); await work(); await new Promise(resolve => setImmediate(resolve)); };
  search.schedule({ continueIndex: true }); await run(); assert.equal(related.length, 1); assert.equal(search.current().related.state, 'asking'); assert.equal(search.current().canResume, true);
  search.resume(); await run(); assert.equal(related.length, 2, 'asked anew'); assert.equal(search.current().related.state, 'loading');
  // The same with a retry that is waiting for the model.
  assert.equal(timers.size, 1); state = 'ready'; search.resume(); assert.equal(timers.size, 1); await run(); assert.equal(related.length, 3); assert.equal(search.current().related.state, 'ready'); assert.equal(timers.size, 0);
});
test('the second group is asked again although "go on searching" failed for the first one', async () => {
  const { createSessionSearch } = await load(), timers = new Map(); let id = 0, related = 0, down = false;
  const search = createSessionSearch({ queryText: () => 'green lamp', changed() {}, later(run) { timers.set(++id, run); return id; }, dropLater(one) { timers.delete(one); },
    async api(url, { signal } = {}) { if (url.includes('part=related')) { if (++related === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('stopped')))); return { ok: true, state: 'ready', results: [] }; }
      if (down) throw Object.assign(Error('no network'), { status: 0 }); return { ok: true, results: [{ id: 'a' }], total: 1, coverage: { phase: 'timeout', complete: false }, reason: 'deadline' }; } });
  const run = async () => { const [one, work] = timers.entries().next().value; timers.delete(one); await work(); await new Promise(resolve => setImmediate(resolve)); };
  search.schedule({ continueIndex: true }); await run(); assert.equal(search.current().related.state, 'asking');
  down = true; search.resume(); await run(); assert.equal(search.current().failed, true); assert.equal(related, 2); assert.equal(search.current().related.state, 'ready', 'and not "searching" for ever');
});
test('what the second group brought stays when a request of the first one fails that was already on its way', async () => {
  const { createSessionSearch } = await load(), timers = new Map(); let id = 0, answer = null, fail = null, asked = 0;
  const search = createSessionSearch({ queryText: () => 'green lamp', changed() {}, later(run) { timers.set(++id, run); return id; }, dropLater(one) { timers.delete(one); },
    async api(url) { if (url.includes('part=related')) return new Promise(resolve => { answer = resolve; }); return ++asked === 1 ? { ok: true, results: [{ id: 'a' }], total: 1, coverage: pending(4) } : new Promise((_, reject) => { fail = reject; }); } });
  const next = () => { const [one, work] = timers.entries().next().value; timers.delete(one); return work(); }, turn = () => new Promise(resolve => setImmediate(resolve));
  search.schedule({ continueIndex: true }); await next(); assert.equal(search.current().related.state, 'asking');
  await next(); const running = next(); answer({ ok: true, state: 'ready', results: [{ id: 'n' }] }); await turn(); assert.equal(search.current().related.results.length, 1);
  fail(Object.assign(Error('down'), { status: 500 })); await running; assert.equal(search.current().failed, true); assert.deepEqual([search.current().related.state, search.current().related.results.length], ['ready', 1]);
});
// "Pause search index building" stops the building, not the search: what is indexed remains searchable (the hint of the switch).
test('building is paused: the whole library is still searched after the preview, the second group comes, and no sentence promises more', async () => {
  const S = await import(require('node:url').pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/session-search-state.js')).href);
  const paused = (more = {}) => ({ phase: 'paused', complete: true, sessions: 900, indexedSessions: 900, pendingSessions: 0, ...more });
  const run = async replies => {
    const f = await fixture(replies), said = []; f.search.schedule();
    for (let i = 0; f.timers.size && i < 20; i++) { await f.tick(); await Promise.resolve(); const key = S.sessionSearchNotices(f.search.current())[0]?.key; if (!said.includes(key)) said.push(key); }
    await new Promise(resolve => setTimeout(resolve, 0)); return { ...f, said, last: f.search.current() };
  };
  const nothing = await run([{ ok: true, results: [], lexicalPreview: true, coverage: paused() }, { ok: true, results: [], coverage: paused() }]);
  assert.deepEqual([nothing.requests(), nothing.last.loading, nothing.last.related?.state, S.wordsNotice(nothing.last).key], [2, false, 'ready', 'session.searchWordsNone']);
  assert.deepEqual(nothing.said, ['session.searchCoverage'], 'nobody prepares an index, and everything has been read');
  // Not everything is indexed: that is said, with the numbers, and nothing goes on for ever.
  const some = paused({ complete: false, indexedSessions: 600, pendingSessions: 300 });
  const partly = await run([{ ok: true, results: [], lexicalPreview: true, coverage: some }, { ok: true, results: [], coverage: some }]);
  assert.deepEqual([partly.requests(), partly.said, S.wordsNotice(partly.last)], [2, ['session.searchIndexPaused'], { key: 'session.searchWordsNoneYet', params: { count: 300 } }]);
  // The preview ran out of time half way: "going on" is true.
  const cut = await run([{ ok: true, results: [], lexicalPreview: true, next: 'n1', coverage: paused({ complete: false, unsearchedSessions: 900 }) }, { ok: true, results: [], next: 'n2', coverage: paused({ complete: false, unsearchedSessions: 400 }) }, { ok: true, results: [{ id: 'z' }], coverage: paused() }]);
  assert.deepEqual([cut.requests(), /&from=n2$/.test(cut.urls[2]), cut.last.results.map(row => row.id)], [3, true, ['z']]);
});
test('stopped after repeated time-outs: no sentence says that somebody is still looking', async () => {
  const S = await import(require('node:url').pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/session-search-state.js')).href);
  const f = await fixture([{ ok: true, results: [], partial: true, coverage: { phase: 'timeout', complete: false, sessions: null, indexedSessions: null, pendingSessions: null, preparedThisRequest: 0 } }]); f.search.schedule();
  for (let i = 0; f.timers.size && i < 20; i++) await f.tick();
  assert.equal(f.search.current().canResume, true);
  assert.deepEqual([S.sessionSearchNotices(f.search.current())[0].key, S.wordsNotice(f.search.current()).key], ['session.searchProgressUnavailable', 'session.searchWordsStopped']);
  assert.equal(S.wordsNotice({ ...f.search.current(), loading: true }).key, 'session.searchWordsLooking');
});
test('a large library that is searched in parts: the second group is asked once more when later parts brought rows with some of the words', async () => {
  const { createSessionSearch } = await load(), run = async later => {
    const timers = new Map(), near = []; let id = 0; const part = (some, next) => ({ ok: true, asks: true, results: [], total: 0, some: some.map(one => ({ id: one, match: 'some' })), ...(next ? { next } : {}), coverage: next ? { ...pending(4), phase: 'idle', unsearchedSessions: 5 } : { phase: 'idle', complete: true, sessions: 9, indexedSessions: 9, pendingSessions: 0 } });
    const replies = [part(['a'], 'x~y~z'), part(later)], search = createSessionSearch({ queryText: () => 'what about the garden fence?', changed() {}, later(work) { timers.set(++id, work); return id; }, dropLater(one) { timers.delete(one); },
      async api(url) { if (url.includes('part=related')) { near.push(url); return { ok: true, state: 'ready', results: [], far: near.length > 1 ? ['a', 'b'] : ['a'] }; } return replies.shift(); } });
    search.schedule({ continueIndex: true }); while (timers.size) { const [one, work] = timers.entries().next().value; timers.delete(one); await work(); await new Promise(resolve => setImmediate(resolve)); }
    return { asked: near.length, far: search.current().related.far };
  };
  assert.deepEqual(await run(['b']), { asked: 2, far: ['a', 'b'] }); assert.deepEqual(await run([]), { asked: 1, far: ['a'] });
});
