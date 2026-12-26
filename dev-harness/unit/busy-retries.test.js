'use strict';
// Short refusals are settled by the workbench itself: a file held for a moment, and a search across conversations that are being written.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const { functionBlock, constBlock } = require('../lib/source-slice');
const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
function load(file, constants, name, context = {}) {
  const text = source(file), parts = [...constants.map(key => constBlock(text, key)), functionBlock(text, name)];
  for (const part of parts) assert.ok(part.length > 30, name + ' was found');
  const clock = { now: 0, waits: [] };
  const box = vm.createContext({ ...context, String, Object, Error, Promise, Date: { now: () => clock.now }, setTimeout: (run, ms) => { clock.now += ms; clock.waits.push(ms); queueMicrotask(run); } });
  return { run: vm.runInContext(parts.join('\n') + '\n' + name, box), clock };
}
const busy = brief => Object.assign(new Error('busy'), { code: 'resource_busy', brief });

test('a file that another call holds for a moment is asked for again, within a bound', async () => {
  let calls = 0, until = 3;
  const { run, clock } = load('06g-resource-leases.js', ['BRIEF_LEASE_WAIT_MS', 'BRIEF_LEASE_POLL_MS', 'BRIEF_LEASE_QUIET_MS', 'BRIEF_LEASE_WAIT_MAX_MS', 'refusedLeases'], 'acquireBriefLease', { process: { env: {} }, Number, Math, Map, noteRefusedLease() {}, longestHolder: (blockers, shown) => shown, resourceBlockers: () => [], acquireResourceLease: async () => { if (++calls < until) throw busy(true); return 'token'; } });
  assert.equal(await run('g', []), 'token'); assert.equal(calls, 3);
  calls = 0; until = Infinity; clock.now = 0;
  await assert.rejects(run('g', []), { code: 'resource_busy' });
  assert.ok(clock.now >= 15000 && clock.now < 15200 && calls > 50);
});

test('a lease for a whole task and any other failure are reported at once', async () => {
  for (const error of [busy(false), Object.assign(new Error('x'), { name: 'AbortError' })]) {
    let calls = 0;
    const { run } = load('06g-resource-leases.js', ['BRIEF_LEASE_WAIT_MS', 'BRIEF_LEASE_POLL_MS', 'BRIEF_LEASE_QUIET_MS', 'BRIEF_LEASE_WAIT_MAX_MS', 'refusedLeases'], 'acquireBriefLease', { process: { env: {} }, Number, Math, Map, noteRefusedLease() {}, longestHolder: (blockers, shown) => shown, resourceBlockers: () => [], acquireResourceLease: async () => { calls++; throw error; } });
    await assert.rejects(run('g', []), thrown => thrown === error); assert.equal(calls, 1);
  }
});

const changed = (code = 'session_search.source_changed') => Object.assign(new Error(code), { code });
// A library of made-up conversations: open() is one scope over the given ones, and refuses as told. step() runs before each scope.
function library({ resting, active = [], waiting = [], refuse = () => null, supported = true, answer = null, step = () => {}, other = [], real = null }) {
  const scopes = [], text = source('13as-session-fulltext-consumers.js'), turnSettlers = new Map([['me', {}]]); let scope = null;
  const hooks = { restingThreads: async () => supported ? { resting: resting.filter(id => !active.includes(id)), active: [...active] } : null, newestThreads: async (ids, n) => ids.slice(0, n),
    threadCounts: async id => !other.includes(id) && (resting.includes(id) || active.includes(id)),
    search: async () => answer?.(scope) || { ok: true, results: scope.ids.filter(id => id.startsWith('hit')).map(id => ({ id, score: id.startsWith('hitexact') ? 31 : 1 })), coverage: { sessions: scope.ids.length, indexedSessions: scope.ids.filter(id => !waiting.includes(id)).length, pendingSessions: scope.ids.filter(id => waiting.includes(id)).length, complete: !scope.ids.some(id => waiting.includes(id)) } },
    pendingThreads: () => waiting.filter(id => scope.ids.includes(id)), searchTotals: () => scope && scope.totals, codeHints: () => [], withCode: rows => rows };
  const box = vm.createContext({ SessionFullTextHooks: hooks, turnSettlers, logEvent() {}, setTimeout: run => queueMicrotask(run), Date });
  vm.runInContext(text.split(/\r?\n/).find(row => row.startsWith('const SEARCH_GROUP')) + '\n' + ['searchSettledThreads', 'unreadNames', 'withSearchTotals'].map(name => functionBlock(text, name)).join('\n'), box);
  const open = async (limits, work) => { scopes.push(limits); scope = limits || { ids: [...resting, ...active] }; step(scopes.length); const code = refuse(limits, scopes.length); if (code) throw changed(code); return work(); };
  const search = real || (async () => ({ ok: true, results: scope.ids.filter(id => /^(hit|new)/.test(id)), coverage: { pendingSessions: 0 } }));
  return { scopes, turnSettlers, run: (options = {}) => box.searchSettledThreads(open, options.work ? () => options.work(() => box.withSearchTotals(search)) : () => box.withSearchTotals(search), 'q', { own: 'me', ...options }) };
}
const moving = limits => limits ? null : 'session_search.source_changed';

test('a quiet library is searched once, as a whole', async () => {
  const { run, scopes } = library({ resting: ['hit1', 'b'] });
  assert.deepEqual([...(await run()).results], ['hit1']); assert.deepEqual(scopes, [null]);
});

test('while others write, small groups name the candidates and only those go through the real search', async () => {
  const resting = Array.from({ length: 150 }, (_, n) => (n % 50 ? 'x' : 'hit') + n); resting.push('new1');
  const { run, scopes } = library({ resting, active: ['me', 'busy1', 'busy2', 'steward'], other: ['steward'], waiting: ['new1', 'hit50'], refuse: moving });
  const found = await run();
  assert.deepEqual([...found.results].sort(), ['hit0', 'hit100', 'hit50', 'new1']);
  assert.deepEqual(scopes.slice(1).map(limits => [limits.ids.length, limits.lexicalOnly === true]), [[64, true], [64, true], [23, true], [4, false]]);
  assert.deepEqual([found.skippedActive, found.coverage.sessions, found.coverage.indexedSessions, found.coverage.pendingSessions, found.coverage.complete, found.partial], [2, 151, 151, 0, false, true]);
  assert.match(found.skippedNote, /2 条聊天正在运行/);
  // The page is told which ones, so that it keeps their rows. A tool gets the number only.
  assert.equal(found.rereading, undefined); const page = await library({ resting, active: ['busy1', 'busy2', 'steward'], other: ['steward'], refuse: moving }).run({ own: '' }); assert.deepEqual([...page.rereading], ['busy1', 'busy2']);
  const written = await library({ resting, waiting: resting.slice(0, 30), refuse: moving }).run({ own: '' }); assert.ok(written.rereading.length >= 14 && written.rereading.every(id => resting.slice(0, 30).includes(id)), 'nor those that are written and stood in no last step');
});

test('a group that changes is asked again on its own; one that never rests is counted, not waited for', async () => {
  const resting = Array.from({ length: 128 }, (_, n) => 'hit' + n); let first = 0;
  const once = library({ resting, refuse: limits => !limits || limits.lexicalOnly && limits.ids[0] === 'hit0' && !first++ ? 'session_fulltext_source.busy' : null });
  assert.equal((await once.run()).skippedActive, undefined); assert.equal(once.scopes.length, 5);
  const never = library({ resting, refuse: limits => !limits || limits.ids[0] === 'hit0' ? 'session_search.index_changed' : null });
  assert.equal((await never.run()).skippedActive, 64);
});

test('a group that ran out of time, or whose index moved, is not taken for one without hits', async () => {
  const soft = reason => ({ ok: true, results: [], partial: true, reason, coverage: {} });
  const slow = await library({ resting: ['hit1', 'b'], refuse: moving, answer: () => soft('deadline') }).run();
  assert.deepEqual([slow.results.length, slow.coverage.unsearchedSessions, slow.coverage.complete, slow.partial], [0, 2, false, true]); assert.equal(slow.skippedActive, undefined, 'they were not running, there was no time');
  let asked = 0; const moved = await library({ resting: ['hit1'], refuse: moving, answer: () => asked++ ? null : soft('index_changed') }).run();
  assert.deepEqual([[...moved.results], moved.coverage.complete], [['hit1'], true]);
  const last = await library({ resting: ['hit1'], refuse: moving, real: async () => ({ ...soft('deadline'), indexed: null, coverage: { phase: 'timeout', pendingSessions: null, complete: false } }) }).run();
  assert.deepEqual([last.reason, last.indexed, last.coverage.pendingSessions, last.coverage.complete, last.partial], ['deadline', null, null, false, true]);
});

test('a conversation that writes for a moment while its group is chosen is counted, and one that is deleted is dropped', async () => {
  const active = [], brief = library({ resting: ['a', 'hit1'], active, refuse: moving, step: n => { if (n === 1) active.push('hit1'); if (n === 2) active.pop(); } });
  const found = await brief.run(); assert.deepEqual([found.results.length, found.skippedActive, found.coverage.complete], [0, 1, false]);
  const resting = ['a', 'hit1', 'hit2'], gone = library({ resting, refuse: limits => !limits ? 'session_search.source_changed' : !limits.lexicalOnly && resting.includes('hit1') ? (resting.splice(1, 1), 'session_fulltext_source.deleted') : null });
  const rest = await gone.run(); assert.deepEqual([[...rest.results], rest.skippedActive], [['hit2'], undefined]);
});

test('a conversation that is deleted between its group and the last step is not called unread', async () => {
  // Fourteen of the unread ones go along into the last step, where they are read. The other two stay unread.
  const waiting = [...Array.from({ length: 15 }, (_, n) => 'late' + n), 'gone'], resting = ['a', 'hit1', ...waiting];
  const before = await library({ resting: [...resting], waiting, refuse: moving }).run({ own: '' }); assert.deepEqual([before.coverage.pendingSessions, [...before.waiting]], [2, ['late14', 'gone']]);
  const left = [...resting], after = await library({ resting: left, waiting, refuse: limits => { if (limits && !limits.lexicalOnly && left.includes('gone')) { left.splice(left.indexOf('gone'), 1); return 'session_fulltext_source.deleted'; } return moving(limits); } }).run({ own: '' });
  assert.deepEqual([after.coverage.pendingSessions, [...after.waiting]], [1, ['late14']]);
  assert.equal((await library({ resting: [...resting], waiting, refuse: moving }).run()).waiting, undefined, 'a tool is not told which ones');
  // Too long for one request: named only when it is certain which one the number means. Out of time in the last step: no numbers, no names.
  const cut = (inGroup, inLast) => library({ resting: ['a', 'hit1'], refuse: moving, answer: scope => scope.lexicalOnly ? { ok: true, results: [{ id: 'hit1', score: 1 }], total: 1, coverage: { sessions: 2, indexedSessions: 2, pendingSessions: 0, ...(inGroup ? { cutShort: 1 } : {}) }, ...(inGroup ? { cut: inGroup } : {}) } : null,
    real: async () => ({ ok: true, results: ['hit1'], total: 1, coverage: { pendingSessions: 0, ...(inLast ? { cutShort: 1 } : {}) }, ...(inLast ? { cut: inLast } : {}) }) }).run({ own: '' });
  for (const [group, last, name] of [['a', '', 'a'], ['', 'hit1', 'hit1'], ['hit1', 'hit1', 'hit1'], ['a', 'hit1', undefined]]) { const found = await cut(group, last); assert.deepEqual([found.coverage.cutShort, found.cut], [1, name]); }
  const late = await library({ resting: [...resting], waiting, refuse: moving, real: async () => ({ ok: true, results: [], partial: true, reason: 'deadline', coverage: { phase: 'timeout', pendingSessions: null, complete: false } }) }).run({ own: '' }); assert.equal(late.waiting, undefined); assert.ok(late.rereading.length);
});

test('more hits than are looked at: the best come first, and the total counts all of them', async () => {
  const resting = Array.from({ length: 90 }, (_, n) => 'hit' + n); resting.push('hitexact');
  const answer = scope => { const hits = scope.ids.filter(id => id.startsWith('hit')); return { ok: true, total: hits.length, results: hits.map(id => ({ id, score: id === 'hitexact' ? 31 : 1 })), coverage: { sessions: scope.ids.length, indexedSessions: scope.ids.length, pendingSessions: 0 } }; };
  const { run } = library({ resting, refuse: moving, answer, real: async () => ({ ok: true, results: ['hitexact'], total: 50, coverage: { pendingSessions: 0 } }) });
  const found = await run(); assert.deepEqual([found.total, found.coverage.complete, found.partial], [91, true, undefined]);
});

test('a group whose time ran out counts as not searched', async () => {
  const answer = scope => ({ ok: true, total: 0, results: [], coverage: { sessions: 1, indexedSessions: 1, pendingSessions: 0, unsearchedSessions: 1 } });
  const found = await library({ resting: ['a', 'b'], refuse: moving, answer }).run(); assert.deepEqual([found.coverage.unsearchedSessions, found.partial, found.coverage.complete], [2, true, false]); assert.match(found.skippedNote, /2 条聊天这次没来得及搜/);
});

test('an answer that was already sent is not followed by a second one', async () => {
  for (const supported of [true, false]) {
    let sent = 0, first = 0;
    const { run } = library({ supported, resting: ['hit1'], refuse: limits => supported ? moving(limits) : first++ ? null : 'session_search.source_changed' });
    assert.equal(await run({ work: async search => { await search(); sent++; } }), undefined); assert.equal(sent, 1);
  }
});

test('a search that cannot finish says so instead of reporting nothing found', async () => {
  for (const supported of [true, false]) {
    const { run } = library({ supported, resting: ['hit1'], refuse: limits => limits?.lexicalOnly ? null : 'session_search.source_changed' });
    const gaveUp = await run(); assert.deepEqual([gaveUp.ok, gaveUp.retryable, gaveUp.code], [false, true, 'threads_search.busy']);
  }
});

test('a search that lost its permission or was stopped does not start over', async () => {
  for (const [code, signal] of [['session_search.destination_changed'], ['session_search.tool_denied'], ['session_search.source_changed', { aborted: true }]]) {
    const { run, scopes } = library({ resting: ['hit1'], refuse: () => code });
    await assert.rejects(run({ signal }), { code }); assert.equal(scopes.length, 1);
  }
  const ended = library({ resting: ['hit1'], refuse: moving, step: n => { if (n === 2) ended.turnSettlers.set('me', {}); } });
  await assert.rejects(ended.run(), { code: 'session_search.destination_changed' }); assert.equal(ended.scopes.length, 2);
});

test('the two-step search on a real index: the moving conversation is left out, counted, and not purged', async t => {
  const { fixture } = require('../lib/fulltext-consumer-fixture.js');
  const f = await fixture(); t.after(() => f.close()); f.stopClock();
  for (const id of ['Quiet', 'Writing', 'Destination', 'Other']) await f.put(id, [{ role: 'user', id: 'm1', turnSeq: 1, content: (id === 'Other' ? 'unrelated' : 'zebra quokka needle text ') + id }], { head: { title: id + ' thread', cwd: f.directory, kind: 'mission', updatedAt: '2026-10-24T08:00:00.000Z' } });
  const entry = f.installEntrypoints(), hooks = f.context.SessionFullTextHooks;
  const found = async () => { const value = await entry.threadHistorySearch({ q: 'zebra quokka' }, f.ctx); return JSON.parse(JSON.stringify([(value.results || []).map(row => row.sessionId).sort(), value.skippedActive ?? null, value.ok])); };
  assert.deepEqual(await found(), [['Quiet', 'Writing'], null, true], 'the asking conversation is not its own hit');
  entry.withRestarts(); f.context.turnSettlers.set('Writing', {});
  const metadata = hooks.metadata; let whole = 0;
  hooks.metadata = async (...args) => { if (!hooks.searchTotals()) { whole++; throw changed(); } return metadata(...args); };
  assert.deepEqual(await found(), [['Quiet'], 1, true]); assert.equal(whole, 1, 'the query and its two words try the short way together, once, and then go round');
  f.context.turnSettlers.delete('Writing'); hooks.metadata = metadata;
  assert.deepEqual(await found(), [['Quiet', 'Writing'], null, true], 'nothing was purged from the index');
});

test('a turn learns how many other chats work in its folder at that moment', () => {
  const turnSettlers = new Map([['a', { folder: 'x' }], ['b', {}], ['c', { folder: 'y' }]]), activeChildren = new Map([['b', { session: { cwd: 'X' } }]]), owner = {};
  turnSettlers.set('me', owner);
  const box = vm.createContext({ turnSettlers, activeChildren, samePathKey: value => String(value).toLowerCase() });
  const count = vm.runInContext(functionBlock(source('04-permission-runtime.js'), 'otherTurnsInFolder') + '\notherTurnsInFolder', box);
  assert.equal(count('me', 'X', owner), 2); assert.equal(owner.folder, 'x');
  assert.equal(count('me', 'Z', owner), 0); assert.equal(count('c', 'Z', null), 1);
});

test('with the index off the numbers of the whole library are not called complete', async () => {
  const off = { ok: true, results: [], degraded: 'index_disabled' };
  const found = await library({ resting: ['a', 'b'], refuse: moving, real: async () => off }).run();
  assert.equal(found.coverage, undefined); assert.equal(found.degraded, 'index_disabled');
  const ui = await library({ resting: ['a', 'b'], refuse: moving, real: async () => ({ ok: true, results: [], scope: { messageText: false }, coverage: { sessions: 1, complete: true } }) }).run();
  assert.deepEqual([ui.coverage.sessions, ui.coverage.complete], [2, false]);
});
