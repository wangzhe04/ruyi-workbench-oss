'use strict';
// Several searches at the same time, and the several searches inside one (a question and its words): the library is read once for all of
// them, and nobody gets another answer because of that. Measured in dev-harness/search-groups/searches-at-once.md; the comparison with
// the program of before, on invented libraries, is dev-harness/search-groups/same-answers.cjs.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), vm = require('node:vm');
const { fixture: base } = require('../lib/work-data-session-fulltext-fixture.js');
const { fixture } = require('../lib/fulltext-consumer-fixture');
const plain = value => JSON.parse(JSON.stringify(value)), ids = rows => Array.from(rows || [], row => row.sessionId || row.reference?.sessionId || row.id);
const PIECE = /_fulltext-index-v1[\\/][^\\/]+[\\/][a-f0-9]{32}\.\d+\.json$/, MANIFEST = /_fulltext-index-v1[\\/][^\\/]+[\\/]manifest\.json$/;

// Counts what is opened for reading, and can hold back a file until it is let go.
async function watched(work) {
  const real = { open: fs.open, readFile: fs.readFile }, opened = [], held = [];
  const watch = { count: wanted => opened.filter(file => wanted.test(file)).length, opened, clear: () => { opened.length = 0; },
    // Holds back the next file of this name. reached: somebody waits for it.
    hold(wanted) { const gate = { wanted, used: false }; gate.open = new Promise(resolve => { gate.release = resolve; }); gate.reached = new Promise(resolve => { gate.reach = resolve; }); held.push(gate); return gate; } };
  const look = async file => { opened.push(String(file)); const gate = held.find(one => !one.used && one.wanted.test(String(file))); if (gate) { gate.used = true; gate.reach(); await gate.open; } };
  fs.open = async function (file, ...rest) { if (!rest[0] || rest[0] === 'r') await look(file); return real.open.call(this, file, ...rest); };
  fs.readFile = async function (file, ...rest) { await look(file); return real.readFile.call(this, file, ...rest); };
  try { return await work(watch); } finally { Object.assign(fs, real); for (const gate of held) gate.release(); }
}
const say = (content, more = {}) => ({ id: 'm', role: 'user', turnSeq: 1, content, ...more });
async function library(t, threads = 40) {
  const f = await base(); t.after(() => f.close());
  for (let n = 0; n < threads; n++) await f.put('T' + String(n).padStart(3, '0'), [say((n % 4 ? 'plain' : 'copper') + ' text ' + n), say(n % 7 ? 'nothing' : 'kettle', { id: 'n', turnSeq: 2 })]);
  // Like the program: the source of a conversation is read when the scope opens, and its state is known from then on (13as).
  const epochs = new Map(), host = { ...f.host, authorizedEpoch: sid => f.allowed.get(sid) === false ? null : epochs.get(sid) ?? null };
  const create = more => vm.runInNewContext('SessionFullTextIndex', f.hookContext).create({ ...host, ...more }), index = create();
  const step = async () => { for (let n = 0; n < Math.ceil(threads / 16) + 1; n++) await index.step(16); for (const sid of f.catalog) epochs.set(sid, await f.host.epoch(sid)); }; await step();
  return { ...f, index, step, restart: create };
}

test('searches at the same time read every piece of the index once, and each finds what it finds alone', async t => {
  const f = await library(t), questions = ['copper', 'kettle', 'copper text', 'plain', 'nowhere at all', 'text 12'], alone = [];
  for (const q of questions) alone.push(plain((await f.index.search(q, null, 20)).results));
  await watched(async watch => {
    const found = await Promise.all(questions.map(q => f.index.search(q, null, 20)));
    assert.deepEqual(found.map(one => plain(one.results)), alone); assert.ok(alone[0].length === 10 && alone[4].length === 0);
    assert.equal(watch.count(PIECE), 40); assert.equal(watch.count(MANIFEST), 40);
    watch.clear(); await f.index.search('copper', null, 20); assert.equal(watch.count(PIECE), 40, 'nothing is kept from one search to the next');
  });
});

test('a search that comes when another one is half way takes part in the rest and reads the beginning itself', async t => {
  const f = await library(t, 60), alone = plain((await f.index.search('kettle', null, 20)).results);
  await watched(async watch => {
    const gate = watch.hold(/T030[\\/][a-f0-9]{32}\.0\.json$/), first = f.index.search('copper', null, 20); await gate.reached;
    const before = watch.count(PIECE), second = f.index.search('kettle', null, 20); gate.release();
    assert.deepEqual(plain((await second).results), alone); await first;
    assert.ok(before > 20 && before < 45, 'half way: ' + before); assert.ok(watch.count(PIECE) <= 60 + before, watch.count(PIECE) + ' pieces for two searches over 60, the second one came after ' + before);
  });
});

test('one that stops stops alone', async t => {
  const f = await library(t), alone = plain((await f.index.search('kettle', null, 20)).results);
  await watched(async watch => {
    const gate = watch.hold(/T020[\\/][a-f0-9]{32}\.0\.json$/); let stopped = false;
    const leaving = f.index.search('copper', null, 20, { check: () => { if (stopped) throw Object.assign(Error('stopped'), { code: 'fixture.stopped' }); } });
    const staying = f.index.search('kettle', null, 20), refused = assert.rejects(leaving, { code: 'fixture.stopped' }); await gate.reached; stopped = true; gate.release();
    await refused; assert.deepEqual(plain((await staying).results), alone); assert.equal(watch.count(PIECE), 40, 'what the first one had begun to read is not read again');
  });
});

test('each asker sees only what he may see, whoever reads', async t => {
  const f = await library(t), narrow = {}, wide = {}, may = (sid, context) => context !== narrow || sid !== 'T004' && sid !== 'T007';
  const index = f.restart({ authorize: async (sid, context) => may(sid, context), assertAuthorized: may });
  for (let round = 0; round < 3; round++) {
    const [all, some, rest] = await Promise.all([index.search('copper', wide, 20), index.search('copper', narrow, 20), index.search('kettle', narrow, 20)]);
    assert.ok(ids(all.results).includes('T004')); assert.deepEqual(ids(some.results), ids(all.results).filter(id => id !== 'T004'));
    assert.ok(!ids(rest.results).includes('T007') && rest.results.length === 5); assert.deepEqual([all.coverage.sessions, some.coverage.sessions], [40, 38]);
  }
});

test('whoever comes after the index has changed does not get the piece from before', async t => {
  for (const held of [/T008[\\/]manifest\.json$/, /T008[\\/][a-f0-9]{32}\.0\.json$/]) {
    const f = await library(t, 12);
    await watched(async watch => {
      const gate = watch.hold(held), early = f.index.search('copper', null, 20).then(value => ids(value.results), error => String(error.code)); await gate.reached;
      await f.put('T008', [say('a saffron coat')]); await f.step();
      const late = f.index.search('saffron', null, 20), old = f.index.search('copper', null, 20);
      assert.deepEqual(ids((await late).results), ['T008']); assert.deepEqual(ids((await old).results), ['T000', 'T004']);
      gate.release(); const before = await early; assert.ok(/changed/.test(before) || !before.includes('T008'), 'and the early one does not show text that is gone: ' + before);
    });
  }
});

test('a broken piece is said to everybody once, and is not remembered', async t => {
  const f = await library(t, 12), folder = path.join(f.sessions, '_fulltext-index-v1', 'T008'), file = path.join(folder, (await fs.readdir(folder)).find(name => /\.0\.json$/.test(name))), whole = await fs.readFile(file);
  await fs.writeFile(file, whole.toString('utf8').replace('COPPER', 'SILVER'));
  await watched(async watch => {
    const ended = await Promise.allSettled(['copper', 'kettle', 'plain'].map(q => f.index.search(q, null, 20)));
    assert.deepEqual(ended.map(one => one.reason?.code), Array(3).fill('session_fulltext.shard_invalid')); assert.equal(watch.count(/T008[\\/][a-f0-9]{32}\.0\.json$/), 1);
  });
  await fs.writeFile(file, whole); assert.equal((await f.index.search('copper', null, 20)).results.length, 3);
});

test('after a start, searches at the same time prove every conversation once between them', async t => {
  const f = await library(t), index = f.restart(), messages = /T\d+\.messages\.ndjson$/, alone = f.restart(); let one = 0;
  await watched(async watch => { await alone.search('nowhere at all', null, 20); one = watch.count(messages); });
  await watched(async watch => {
    const found = await Promise.all(['nowhere at all', 'not here', 'nor here', 'missing'].map(q => index.search(q, null, 20)));
    assert.ok(found.every(value => value.coverage.complete && value.coverage.indexedSessions === 40)); assert.equal(one, 40); assert.equal(watch.count(messages), 40);
  });
  // The one who was proving stops: the other one does it himself.
  const third = f.restart(), wide = {}, leaving = {}; let stopped = false;
  await watched(async watch => {
    const gate = watch.hold(messages), first = assert.rejects(third.search('missing', leaving, 20, { check: () => { if (stopped) throw Object.assign(Error('stopped'), { code: 'fixture.stopped' }); } }), { code: 'fixture.stopped' }), second = third.search('missing', wide, 20);
    await gate.reached; stopped = true; gate.release(); await first; const value = await second; assert.equal(value.coverage.complete, true); assert.equal(value.coverage.indexedSessions, 40);
  });
});

test('who waits for the proof of another search keeps his own time limit and his own stop', async t => {
  const f = await library(t, 6); f.hookContext.setTimeout = setTimeout;   // the fixture has no clock of its own
  const index = f.restart(), messages = /T000\.messages\.ndjson$/;   // the one without 'plain': only its proof can be waited for
  await watched(async watch => {
    const gate = watch.hold(messages), first = index.search('missing', {}, 20); await gate.reached;
    let released = false; const soon = work => Promise.race([work, new Promise((_, no) => setTimeout(() => no(Error('still waiting')), 8000))]);
    const late = await soon(index.search('plain', {}, 20, { proveUntil: Date.now() + 200 })); assert.equal(released, false); assert.equal(late.results.length, 4, 'what was found is told'); assert.ok(late.coverage.unprovenSessions > 0 || !late.coverage.complete);
    let stopped = false; setTimeout(() => { stopped = true; }, 150);
    await soon(assert.rejects(index.search('plain', {}, 20, { check: () => { if (stopped) throw Object.assign(Error('stopped'), { code: 'fixture.stopped' }); } }), { code: 'fixture.stopped' }));
    released = true; gate.release(); assert.equal((await first).coverage.complete, true);
  });
});

test('when the others go on writing, the words that are left are named at once and not waited for one by one', async t => {
  const { f } = await tools(t), byWords = vm.runInContext('threadSearchByWords', f.context), asked = [];
  const busy = async one => { asked.push(one.q); return one.q === 'kettle' ? { ok: false, code: 'threads_search.busy', retryable: true } : { ok: true, results: one.q === 'copper' ? [{ sessionId: 'x', score: 1, snippet: 'x' }] : [] }; };
  const out = await byWords({ q: 'copper kettle cellar harbour' }, {}, busy);
  assert.deepEqual(asked, ['copper kettle cellar harbour', 'copper', 'kettle']); assert.deepEqual(plain(out.wordsNotFinished), ['kettle', 'cellar', 'harbour']); assert.deepEqual([out.partial, out.reason], [true, 'busy']); assert.equal(out.results.length, 1);
  // Part of the library was not read: a word without a row there is not finished, and not found nowhere.
  const half = await byWords({ q: 'copper kettle' }, {}, async one => ({ ok: true, results: one.q === 'copper' ? [{ sessionId: 'x', score: 1, snippet: 'x' }] : [], ...(one.q === 'kettle' ? { partial: true, reason: 'time' } : {}) }));
  assert.deepEqual(plain(half.wordsNotFinished), ['kettle']); assert.equal(half.wordsFoundNowhere, undefined);
  // Only one that is being written was left out, as always while others work: no reason to search again.
  const others = await byWords({ q: 'copper kettle' }, {}, async one => ({ ok: true, partial: true, results: one.q === 'copper' ? [{ sessionId: 'x', score: 1, snippet: 'x' }] : [] }));
  assert.equal(others.wordsNotFinished, undefined); assert.deepEqual(plain(others.wordsFoundNowhere), ['kettle']);
});

// The scopes alone (13as), with a source that a test can hold back.
function scopes(count) {
  const source = require('node:fs').readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/13as-session-fulltext-consumers.js'), 'utf8').replace(/\n\/\/ Lazy composition:[\s\S]*$/, '\n');
  const { EventEmitter } = require('node:events'), names = Array.from({ length: count }, (_, n) => 'S' + n), state = { epochs: new Map(names.map(id => [id, 'e' + id])), reads: [], heads: 0, serial: 0, hold: null };
  const read = async id => { const now = state.epochs.get(id), gate = state.hold?.id === id ? state.hold : null; state.reads.push(id); if (gate) { state.hold = null; gate.reach(); await gate.open; } else await new Promise(resolve => setImmediate(resolve)); return now; };
  const files = { sequence: () => 1, epoch: read, scan: async () => null, inspect: async id => { state.heads++; const epoch = state.epochs.get(id); await new Promise(resolve => setImmediate(resolve)); return { head: { id, kind: 'mission' }, epoch, sequence: 1 }; } };
  const privacy = { disclosurePolicyGuard: () => () => {}, withPolicy: (_, work) => work(), foreignView: value => value, prepareLocalDisclosure: async (_, build) => ({ value: await build(), assert() {} }), displayText: async (_, value) => value };
  const hooks = vm.runInContext(source + '\nSessionFullTextConsumers;', vm.createContext({ require, structuredClone, Buffer, SessionFullTextHooks: {} })).create({ readConfig: async () => ({}), configGeneration: () => 0, uiAuthority: async () => ({ scopeId: 'ui', assert() {}, revalidate: async () => {} }), modelAuthority: async () => { throw Error('unused'); },
    source: () => files, catalog: async () => names.slice(), metadata: head => ({ id: head.id, cwd: '' }), projectKey: () => '', redact: value => value, privacy, bindIndex: () => ({}), sourceSerial: () => state.serial });
  const hold = id => { const gate = { id }; gate.open = new Promise(resolve => { gate.release = resolve; }); gate.reached = new Promise(resolve => { gate.reach = resolve; }); state.hold = gate; return gate; };
  return { hooks, state, hold, names, ui: work => hooks.withUI(new EventEmitter(), new EventEmitter(), null, work) };
}

test('askers at the same time share the first and the last look at the sources, but nobody takes a last look that began before his own', async () => {
  const f = scopes(50); await Promise.all(Array.from({ length: 4 }, () => f.ui(() => f.hooks.metadata())));
  assert.equal(f.state.heads, 50); assert.ok(f.state.reads.length < 80 && new Set(f.state.reads).size === 50, f.state.reads.length + ' readings for four last looks at 50 sources');
  // The first asker is reading S20 when it changes on the disk. The second one begins his last look after that and has to see it.
  const g = scopes(50), gate = g.hold('S20'), first = g.ui(() => g.hooks.metadata()); await gate.reached;
  let ready; const second = g.ui(async () => { await g.hooks.metadata(); g.state.epochs.set('S20', 'changed'); ready = true; }); const refused = assert.rejects(second, { code: 'session_search.source_changed' });
  await refused; assert.equal(ready, true); gate.release(); await first;
});

// ── the search tools ──
const WORDS = ['copper', 'kettle', 'saffron', 'cellar', 'ledger', '蓝海', '报价单', '交付周期', '验收'];
async function tools(t, options) {
  const f = await fixture(options); t.after(() => f.close());
  Object.assign(f.context, { setTimeout, clearTimeout, setImmediate, sessionFullTextSourceSerial: () => [...f.storeState.sessionDiskWriteSeq.values()].reduce((sum, n) => sum + n, 0) });
  const entry = f.installEntrypoints(); let day = 1;
  const put = (id, rows, head = {}) => f.put(id, rows.map((row, n) => typeof row === 'string' ? { id: 'm' + n, role: n % 2 ? 'assistant' : 'user', turnSeq: (n >> 1) + 1, content: row } : row), { head: { title: 'title of ' + id, kind: 'mission', cwd: f.directory, updatedAt: new Date(Date.UTC(2026, 0, day++)).toISOString(), ...head } });
  return { f, entry, put, hooks: f.context.SessionFullTextHooks, search: (q, more = {}) => entry.threadHistorySearch({ q, ...more }, f.ctx) };
}
// Until all of it is in the index.
async function indexed(f) {
  const settler = f.context.turnSettlers.get('Destination'); f.context.turnSettlers.clear();   // the background waits while a turn runs
  for (let n = 0; n < 200; n++) { if ((await f.ui('zzzz')).coverage.pendingSessions === 0) { f.context.turnSettlers.set('Destination', settler); return; } await new Promise(resolve => setTimeout(resolve, 20)); }
  assert.fail('not indexed');
}

test('title and message hits together finish a preview without losing partial matches', async t => {
  const { f, put } = await tools(t);
  const q = 'copper kettle';
  for (let i = 0; i < 10; i++) await put('Hit' + i, [i < 6 ? q : 'plain'], i < 6 ? {} : { title: q });
  await put('Hint', ['copper']);
  await indexed(f);
  const preview = query => f.ui(query, null, ({ hooks }) => hooks.search(query, 20, { preview: true }));
  const one = await preview(q), full = await f.ui(q);
  assert.equal(one.coverage.complete, true);
  assert.equal(one.results.length, 10);
  assert.ok(!one.lexicalPreview);
  assert.deepEqual(plain(one.results), plain(full.results));
  assert.deepEqual(plain(one.some), plain(full.some));
  assert.deepEqual(Array.from(one.some, row => row.id), ['Hint']);
  assert.equal((await preview('copper cellar')).lexicalPreview, true);
});

test('a question and its words: one reading, and the same answer as when every word is searched alone', async t => {
  const { f, entry, put, hooks, search } = await tools(t); let state = 41; const below = n => (state = state * 48271 % 2147483647) % n;
  for (let n = 0; n < 32; n++) await put('S' + String(n).padStart(2, '0'), Array.from({ length: 1 + below(5) }, () => Array.from({ length: 6 }, () => below(9) ? 'word' + below(50) : WORDS[below(WORDS.length)]).join(' ')), below(5) ? {} : { title: WORDS[below(WORDS.length)] + ' ' + n });
  await indexed(f); f.stopClock(); const { stewardClampInt } = vm.runInContext('({stewardClampInt})', f.context); assert.equal(typeof stewardClampInt, 'function');
  // As it was before: a scope and a search for the question, then one for every word.
  const alone = args => vm.runInContext('threadSearchByWords', f.context)(args, f.ctx, one => hooks.withModel(f.ctx, 'threads_search', null, async () => entry.stewardImplThreadsSearch({ includeClosed: true, ...one }, f.ctx, f.config)));
  let both = 0; const answer = ({ related, relatedNote, relatedState, some, ...rest }) => plain({ ...rest, coverage: { ...rest.coverage, background: undefined, phase: undefined } });
  for (let n = 0; n < 12; n++) {
    const q = Array.from({ length: 2 + below(3) }, () => WORDS[below(WORDS.length)]).join(' '), limit = below(3) ? {} : { limit: 1 + below(6) }, before = await alone({ q, ...limit });
    await watched(async watch => { const found = await search(q, limit); assert.deepEqual(answer(found), answer(before), q); if (found.someWordsOnly || found.results.some(row => row.matchedWords)) { both++; assert.equal(watch.count(PIECE), 32, 'every piece once: ' + q); } });
  }
  assert.ok(both > 5, 'the words were asked for ' + both + ' times');
  const several = ['copper 蓝海 cellar', '报价单 交付周期', 'ledger saffron', 'kettle 验收 copper'], apart = []; for (const q of several) apart.push(answer(await alone({ q })));
  await watched(async watch => { assert.deepEqual((await Promise.all(several.map(q => search(q)))).map(answer), apart); assert.equal(watch.count(PIECE), 32, 'and once for four such questions at the same time'); });
});

test('time never takes away what was found: a slow first search is still followed by the words', async t => {
  const { f, put, hooks, search } = await tools(t); await put('One', ['copper is here', 'and the cellar']); await put('Two', ['only copper']); await put('Far', ['weather']);
  await indexed(f); const later = f.stopClock(), real = hooks.search; let calls = 0;
  hooks.search = async (...given) => { const found = await real(...given); if (!calls++) later(4000); return found; };
  const slow = await search('copper cellar'); assert.deepEqual(ids(slow.results), ['One', 'Two']); assert.equal(slow.someWordsOnly, true);
  // The time is over after the first word: its rows stay, and the other one is named.
  calls = 0; hooks.search = async (...given) => { const found = await real(...given); if (calls++ === 1) later(60000); return found; };
  const cut = await search('copper cellar'); assert.deepEqual(ids(cut.results), ['Two', 'One']);
  assert.deepEqual([plain(cut.wordsNotFinished), cut.partial, cut.wordsFoundNowhere], [['cellar'], true, undefined]); assert.match(cut.note, /没搜完，别当成没有：cellar/);
});

test('a word that could not be searched is named; the rows of the others stay; what the whole search did not read is still said', async t => {
  const { f } = await tools(t), byWords = vm.runInContext('threadSearchByWords', f.context), row = (sessionId, score = 1) => ({ sessionId, score, snippet: sessionId });
  const answers = { 'copper kettle cellar': { ok: true, results: [], partial: true, reason: 'time', note: '时间到了，还有 7 条较早的聊天没搜到。' }, copper: { ok: true, results: [row('a'), row('b')] }, kettle: { ok: false, code: 'threads_search.timeout', reason: 'deadline', results: [] }, cellar: { ok: true, results: [row('b')] } };
  const found = plain(await byWords({ q: 'copper kettle cellar' }, {}, async ({ q }) => answers[q]));
  assert.deepEqual([found.results.map(one => [one.sessionId, one.matchedWords]), found.wordsNotFinished, found.reason, found.partial], [[['b', ['copper', 'cellar']], ['a', ['copper']]], ['kettle'], 'time', true]);
  assert.match(found.note, /7 条较早的聊天没搜到.*没搜完，别当成没有：kettle/);
  answers['copper kettle cellar'] = { ok: true, results: [row('b', 30)] }; answers.copper = answers.cellar = answers.kettle;
  const none = plain(await byWords({ q: 'copper kettle cellar' }, {}, async ({ q }) => answers[q])); assert.deepEqual([ids(none.results), none.wordsNotFinished, none.partial], [['b'], ['copper', 'kettle', 'cellar'], true]);
});

test('what changes between the first search and the answer is not shown', async t => {
  const { f, put, hooks, search } = await tools(t); await put('One', ['copper and the cellar']); await put('Two', ['only copper']); await put('Three', ['a cellar']); await indexed(f);
  const real = hooks.search, during = async work => { let calls = 0; hooks.search = async (...given) => { const found = await real(...given); if (++calls === 2) await work(); return found; }; try { return await search('copper cellar'); } finally { hooks.search = real; } };
  assert.deepEqual(ids((await during(async () => {})).results), ['One']);
  await assert.rejects(during(() => put('One', ['something else'])), { code: 'session_search.source_changed' }); await indexed(f);
  // Not through the program: only the last look at every source can see it, also at one that is in no row.
  for (const id of ['Three', 'One']) await assert.rejects(during(async () => { const file = path.join(f.sessions, id + '.json'); await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace('title of', 'other title of')); }), /source_changed/, id);
  await indexed(f); await assert.rejects(during(async () => { f.controller.abort(); }), { code: 'session_search.destination_changed' }, 'a stop');
});

test('a value that is protected after the first answer was prepared does not leave with it', async t => {
  const { f, put, hooks, search } = await tools(t, { privacy: 'enhanced' }), secret = 'SYNTHETIC-CODE-7719'; await put('One', ['copper ' + secret + ' and the cellar']); await put('Two', ['only copper']); await indexed(f);
  assert.ok(JSON.stringify(await search('copper cellar')).includes(secret), 'nobody knows yet that it is private');
  const real = hooks.search; let calls = 0;
  hooks.search = async (...given) => { const found = await real(...given); if (++calls === 2) await f.privacy.withPolicy('One', async () => { f.privacy.active().scope.protectValue(secret, 'INTERNAL'); await f.privacy.toolResult({ public: 'kept' }); }); return found; };
  const found = await search('copper cellar'); assert.deepEqual(ids(found.results), ['One']); assert.ok(!JSON.stringify(found).includes(secret)); assert.ok(calls > 3, 'the first answer was made anew: ' + calls + ' searches');
});

test('one of several tools at the same time is stopped: it is refused, the others answer', async t => {
  const { f, entry, put } = await tools(t); for (let n = 0; n < 30; n++) await put('S' + n, [n % 3 ? 'copper' : 'cellar']); await indexed(f);
  const other = new AbortController(), session = { id: 'Second', kind: 'mission', cwd: f.directory, turnSeq: 1 };
  await watched(async watch => {
    const gate = watch.hold(PIECE), one = entry.threadHistorySearch({ q: 'copper cellar' }, f.ctx), two = entry.threadHistorySearch({ q: 'copper cellar' }, { session, sessionId: 'Second', turnSeq: 1, signal: other.signal });
    const refused = assert.rejects(two, { code: 'session_search.destination_changed' }); await gate.reached; other.abort(); gate.release(); await refused;
    const found = await one; assert.equal(found.someWordsOnly, true); assert.equal(found.results.length, 10); assert.equal(watch.count(PIECE), 30);
  });
});

test('in groups: when the time is over after the last group, what was found is still told; one that is being written is no unfinished word', async t => {
  const { f, entry, put, hooks, search } = await tools(t); for (let n = 0; n < 6; n++) await put('S' + n, [n % 2 ? 'copper things' : 'kettle things']); await put('Writing', ['copper']);
  await indexed(f); entry.withRestarts(); f.context.turnSettlers.set('Writing', {}); const later = f.stopClock(), { metadata, newestThreads } = hooks;
  hooks.metadata = async (...given) => { if (!hooks.searchTotals()) throw Object.assign(Error('changed'), { code: 'session_search.source_changed' }); return metadata(...given); };
  const nowhere = await search('copper zebra'); assert.deepEqual([ids(nowhere.results).sort(), plain(nowhere.wordsFoundNowhere), nowhere.wordsNotFinished], [['S1', 'S3', 'S5'], ['zebra'], undefined]);
  let over = false; hooks.newestThreads = async (...given) => { const value = await newestThreads(...given); if (!over) { over = true; later(46000); } return value; };
  const one = await search('copper'); assert.equal(one.ok, true); assert.deepEqual(ids(one.results).sort(), ['S1', 'S3', 'S5']);
  over = false; const two = await search('copper kettle'); assert.equal(two.ok, true); assert.equal(two.results.length, 6);
});
