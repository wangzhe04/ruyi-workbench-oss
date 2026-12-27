'use strict';
// The second group of the conversation search, 「可能相关」: conversations with a passage near the question. It says why it is
// empty, it never shows a conversation of the first group, and what it shows is checked against the text as it is now.
const { test } = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { fixture, actual } = require('../lib/fulltext-consumer-fixture');
const { installModel } = require('../lib/session-search-model');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setup(t, options = {}) {
  const f = await fixture(options.fixture); t.after(() => f.close()); options.before?.(f);
  // The real background preparation. Its short pauses for other work are cut down, there is no other work here.
  Object.assign(f.context, { setTimeout: (work, ms) => setTimeout(work, ms > 0 && ms <= 100 ? 1 : ms), clearTimeout, setImmediate });
  // Up to where the library has been written, as the store of the conversations counts it.
  f.context.sessionFullTextSourceSerial = () => [...f.storeState.sessionDiskWriteSeq.values()].reduce((sum, n) => sum + n, 0);
  f.context.turnSettlers.clear();   // no turn is running: with one the preparation gets a slice every three seconds
  const model = installModel(f, options.model);
  const say = (id, content, head = {}, more = {}) => f.put(id, [{ id: 'm', role: 'user', content, ...more }], { head: { title: id, kind: 'mission', cwd: f.directory, ...head } });
  // A question has a few seconds for comparing and showing. Nothing here is about that limit, so the clock stands still while one is asked,
  // unless a test has put in a clock of its own.
  const clock = f.context.Date ||= Date; let asking = 0, stopped = false;
  const related = async (query = 'a completely different question', limit = 5, filter = null, more = {}) => {
    if (!asking++ && f.context.Date === clock) { f.stopClock(); stopped = true; }
    try { return await f.ui(query, filter, () => f.hooks.related(query, limit, more)); } finally { if (!--asking && stopped) { f.context.Date = clock; stopped = false; } }
  };
  // Everything read and prepared, as after some quiet minutes. Preparation steps aside for every question, so it is watched and not
  // asked all the time: on a full computer the questions of the test would never let it have its turn.
  const idle = () => vm.runInContext('sessionFullTextOwner.backgroundStatus().state', f.context) === 'idle', rests = async () => { for (let n = 0; n < 1000; n++) { await sleep(20); if (idle()) return; } };
  const ready = async () => { for (let n = 0; n < 150; n++) { const value = await f.ui('zzzz'), near = await related(); if (value.coverage.pendingSessions === 0 && near.count && near.count.prepared === near.count.sessions) return near; await rests(); } throw Error('never prepared: ' + JSON.stringify(await related())); };
  const ids = value => Array.from(value.results, row => row.id);
  return { f, model, say, related, ready, idle, ids };
}
const vectorFile = (f, id) => path.join(f.sessions, '_fulltext-index-v1', id, 'vectors.json');

test('near passages come first, marked as related, and a literal hit is not repeated', async t => {
  const { f, say, related, ready, ids } = await setup(t);
  await say('Near', 'something near this topic'); await say('Half', 'only half of it'); await say('Far', 'weather');
  await say('Literal', 'near: the green lamp is here');
  const value = await ready();
  assert.equal(value.state, 'ready'); assert.deepEqual(ids(value).slice(0, 2).sort(), ['Literal', 'Near']); assert.equal(value.results.at(-1).id, 'Half');
  assert.ok(value.results.every(row => row.match === 'related')); assert.ok(value.results[0].near >= value.results[1].near);
  const near = value.results.find(row => row.id === 'Near'); assert.equal(near.snippet, 'something near this topic'); assert.equal(near.reference.matchKind, 'semantic'); assert.equal(near.reference.messageId, 'm');
  const lamp = await related('green lamp'); assert.ok(!ids(lamp).includes('Literal'), 'it contains the words, so it stands in the first group'); assert.ok(ids(lamp).includes('Near'));
  assert.deepEqual(ids(await f.ui('green lamp')), ['Literal']);
});

test('empty says why', async t => {
  const { f, model, say, related, ready, ids } = await setup(t);
  await say('Far', 'weather'); const value = await ready();
  assert.equal(value.state, 'ready'); assert.deepEqual(ids(value), []); assert.deepEqual({ ...value.count, passages: 0 }, { sessions: 1, prepared: 1, unsearched: 0, passages: 0, above: 0 });
  assert.equal((await related('restart k8s-prod-17')).state, 'code'); assert.equal((await related('x')).state, 'short');
  let n = 0; for (const [mode, state] of [['loading', 'loading'], ['unavailable', 'unavailable'], ['timeout', 'timeout']]) { model.set(mode); assert.equal((await related('question number ' + n++)).state, state, mode); }
  model.set('ready'); f.changeConfig({ semanticRetrievalV1: false }); assert.equal((await related()).state, 'off');
});

test('one unreadable attachment and a large library do not switch it off', async t => {
  const { f, say, ready, ids } = await setup(t);
  await say('Near', 'something near this topic');
  await say('Picture', 'photo', {}, { attachments: [{ id: 'x1', name: 'scan.bin', size: 10, path: 'C:/x/scan.bin' }] });
  // More than 4,096 passages: up to 3.2.1 that was the end of the search by meaning.
  for (let s = 0; s < 3; s++) await f.put('Big' + s, Array.from({ length: 120 }, (_, k) => ({ id: 'm' + k, role: 'user', content: ('filler sentence ' + k + ' of ' + s + ' about nothing in particular. ').repeat(20) })), { head: { title: 'big ' + s, kind: 'mission', cwd: f.directory } });
  const value = await ready(); assert.ok(value.count.passages > 4096, String(value.count.passages)); assert.deepEqual(ids(value), ['Near']);
});

test('name, summary and readable attachments are passages too', async t => {
  const { f, say, ready } = await setup(t);
  await say('Name', 'weather', { title: 'near the harbour' }); await say('Summary', 'weather', { summary: 'it was near the station' });
  await say('Preview', 'see file', {}, { attachments: [{ id: 'a1', name: 'a.txt', size: 5, textPreview: 'near the lake' }] });
  const rows = new Map((await ready()).results.map(row => [row.id, row]));
  assert.equal(rows.get('Name').snippet, 'near the harbour'); assert.equal(rows.get('Name').reference, null);
  assert.equal(rows.get('Summary').snippet, 'it was near the station'); assert.equal(rows.get('Preview').snippet, 'near the lake');
  assert.equal(rows.get('Name').summary, '', 'nothing else of the head is sent next to a guess'); assert.ok(f);
});

test('what may not be shown is passed over, and the next one takes its place', async t => {
  const { f, say, related, ready, ids } = await setup(t);
  for (const id of ['A', 'B', 'C', 'D', 'E']) await say(id, 'near ' + id);
  await say('Steward', 'near steward', { kind: 'steward' }); await say('Elsewhere', 'near elsewhere', { cwd: 'C:/other' });
  const all = await ready(); assert.ok(!ids(all).includes('Steward')); assert.equal(all.count.sessions, 6, 'the steward does not count');
  assert.deepEqual(ids(await related(undefined, 5, f.projectKey('C:/other'))), ['Elsewhere']);
  assert.deepEqual(ids(await related(undefined, 10, null, { accepts: async id => id === 'B' || id === 'D' })).sort(), ['B', 'D']);
  // Being written right now: neither shown nor in the way.
  f.storeState.sessionWriteChains.set('A', Promise.resolve()); f.storeState.sessionDeleteTombstones.set('B', 1);
  const value = await related(undefined, 10); assert.equal(value.state, 'ready'); assert.deepEqual(ids(value).sort(), ['C', 'D', 'E', 'Elsewhere']);
});

test('a text that changed after its numbers were made is not shown', async t => {
  const { f, say, related, ready, ids } = await setup(t);
  await say('Old', 'near and dear'); await say('Other', 'near enough'); await ready();
  f.changeConfig({ sessionSearchIndexPausedV1: true });      // nobody prepares it again
  await say('Old', 'something else entirely');
  const value = await related(undefined, 5); assert.deepEqual(ids(value), ['Other']); assert.doesNotMatch(JSON.stringify(value), /dear/);
});

test('a conversation that changes between the check and the answer stops the answer', async t => {
  const { f, say, ready } = await setup(t); await say('A', 'near one'); await say('B', 'near two'); await ready();
  await assert.rejects(f.ui('a question', null, async () => { const value = await f.hooks.related('a question', 5); assert.equal(value.results.length, 2); await say('A', 'near something new'); return value; }), error => /source_changed|disclosure/.test(error.code));
});

test('numbers of 3.1 and 3.2 are converted without the model', async t => {
  const { f, model, say, ready, ids } = await setup(t); await say('Near', 'something near this topic'); await say('Far', 'weather'); await ready();
  const file = vectorFile(f, 'Near'), now = JSON.parse(JSON.parse(fs.readFileSync(file, 'utf8')).text ?? fs.readFileSync(file, 'utf8')); assert.equal(now.schema, 4); assert.equal(now.dims, 384); assert.equal(now.complete, true);
  // The same passages as 3.2.1 wrote them.
  const bytes = name => Buffer.from(now[name], 'base64'), codes = bytes('codes'), entries = {}, texts = {};
  for (let n = 0; n < now.count; n++) { const key = bytes('keys').subarray(n * 32, n * 32 + 32).toString('hex'), full = new Float32Array(768); for (let k = 0; k < 384; k++) full[k] = codes.readInt8(n * 384 + k) / 127; entries[key] = Buffer.from(full.buffer).toString('base64'); texts[key] = bytes('texts').subarray(n * 32, n * 32 + 32).toString('hex'); }
  const old = { schema: 3, space: now.space, sessionId: 'Near', dims: 768, entries, texts };
  f.changeConfig({ semanticRetrievalV1: true }); const before = model.calls();
  await f.hooks.maintenanceResume?.(f.hooks.maintenancePause?.()); fs.writeFileSync(file, JSON.stringify(old));
  await f.hooks.maintenanceResume?.(f.hooks.maintenancePause?.());
  const value = await ready(); assert.deepEqual(ids(value), ['Near']);
  for (let n = 0; n < 100 && JSON.parse(fs.readFileSync(file, 'utf8')).schema !== 4; n++) await sleep(25);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).schema, 4); assert.equal(model.calls() - before <= 1, true, 'only the question was encoded: ' + (model.calls() - before));
});

test('the numbers leave memory on deletion, pause, maintenance and switching off, and the file with them', async t => {
  const { f, say, related, ready, ids } = await setup(t); await say('A', 'near one'); await say('B', 'near two'); await ready();
  assert.ok(fs.existsSync(vectorFile(f, 'A')));
  f.catalog.splice(f.catalog.indexOf('A'), 1); fs.rmSync(path.join(f.sessions, 'A.json')); fs.rmSync(path.join(f.sessions, 'A.messages.ndjson')); await f.hooks.retireSession('A');
  assert.ok(!fs.existsSync(vectorFile(f, 'A'))); assert.deepEqual(ids(await related()), ['B']);
  f.changeConfig({ semanticRetrievalV1: false }); f.hooks.semanticDisabled(); for (let n = 0; n < 200 && fs.existsSync(vectorFile(f, 'B')); n++) await sleep(20);
  assert.ok(!fs.existsSync(vectorFile(f, 'B')), 'switched off: the numbers are gone');
});

test('the form of a file: round trip, foreign shapes, and the newest passages when there are too many', () => {
  const S = vm.runInNewContext(actual('13ao-session-related.js') + '\nSessionPassages;', { require, Buffer, Intl });
  const row = n => ({ key: crypto.createHash('sha256').update('k' + n).digest('hex'), sha: crypto.createHash('sha256').update('t' + n).digest('hex'), mark: n % 2, place: n, codes: S.compress(Array.from({ length: 768 }, (_, k) => Math.sin(n * 7 + k))) });
  const rows = [row(1), row(2), row(3)], file = S.pack(rows, { sessionId: 's', space: 'x', basis: 'a'.repeat(64), complete: true }), entry = S.unpack(file, 's', 'x');
  const plain = list => JSON.stringify(list.map(one => [one.key, one.sha, one.mark, one.place, Array.from(one.codes)]));
  assert.equal(plain(S.rowsOf(entry)), plain(rows));
  for (const bad of [{ ...file, sessionId: 'other' }, { ...file, space: 'y' }, { ...file, count: 4 }, { ...file, schema: 3 }, { ...file, codes: file.codes.slice(4) }, null]) assert.equal(S.unpack(bad, 's', 'x'), null);
  const near = S.nearest(entry, S.question(Array.from({ length: 768 }, (_, k) => Math.sin(14 + k)), 0), 0); assert.equal(near.best[0].n, 1); assert.ok(near.best[0].value > 0.99);
  const ENGLISH = 1, HEAD = 2, BOTH = 4;
  assert.equal(S.markOf('这是中文'), 0); assert.equal(S.markOf('English text'), ENGLISH); assert.equal(S.markOf('这是中文 with one'), BOTH); assert.equal(S.markOf('这是中文 with one', true), BOTH | HEAD);
  assert.equal(S.markOf('nginx 返回 413 Request Entity Too Large，再 reload'), ENGLISH | BOTH, 'Chinese, but most of its letters are Latin');
  for (const neither of ['404 500', 'データベース', 'резервная копия']) assert.equal(S.markOf(neither) & BOTH, BOTH, neither); assert.equal(S.markOf('Wann beginnt die Prüfung für Schüler?'), ENGLISH);
});

// Conversations as vectors: the question lies on the first axis, a passage at the given cosine from it.
const passages = () => vm.runInNewContext(actual('13ao-session-related.js') + '\nSessionPassages;', { require, Buffer, Intl });
function valuesOf(S, question, rows) {
  const vector = Array.from({ length: 768 }, (_, k) => Math.cos(k * k + 1)), mark = S.markOf(question), asked = S.question(vector, mark), side = Array.from(vector, (_, k) => Math.sin(k * 7)), dot = (a, b) => a.reduce((sum, value, k) => k < S.DIMS ? sum + value * b[k] : sum, 0);
  const length = Math.sqrt(dot(vector, vector)), first = vector.map(value => value / length), across = side.map((value, k) => value - dot(side, first) * first[k]), wide = Math.sqrt(dot(across, across)), key = n => crypto.createHash('sha256').update('k' + n).digest('hex');
  const file = S.pack(rows.map(([text, cosine, mark = S.markOf(text)], n) => ({ key: key(n), sha: key(n), mark, place: n, codes: S.compress(first.map((value, k) => cosine * value + Math.sqrt(1 - cosine * cosine) * across[k] / wide)) })), { sessionId: 's', space: 'x', basis: 'a'.repeat(64), complete: true });
  return new Map(S.nearest(S.unpack(file, 's', 'x'), asked, mark, rows.length).best.map(one => [rows[one.n][0], one.value]));
}

test('a text in both scripts lies between the languages: the step takes nothing away from it, and it counts a little more', () => {
  const S = passages(), chinese = '数据库备份什么时候开始', jargon = 'pg_dump 报 connection refused，pg_hba.conf 加一行 host 再 reload', english = 'The backup starts at two in the morning.', near = (value, wanted) => Math.abs(value - wanted) < 0.004;
  // The step can lower a value: here the passage lies the other way. Without the bit such a Chinese text was lost behind it.
  const asked = valuesOf(S, chinese, [[chinese, 0.7], [jargon, 0.7], [english, 0.7]]);
  assert.ok(near(asked.get(chinese), 0.7), 'the same language: as it is'); assert.ok(asked.get(jargon) >= 0.7 + 0.02, 'both scripts: ' + asked.get(jargon)); assert.ok(asked.get(english) >= 0.7 - 0.004);
  assert.ok(asked.get(jargon) >= S.FLOOR && asked.get(chinese) < S.FLOOR);
  // The other way round: the question holds the terms, the text is plain Chinese.
  const mixed = 'Jenkins build 失败 原因'; assert.ok(S.markOf(mixed) & 1); const terms = valuesOf(S, mixed, [[chinese, 0.7], [english, 0.7]]); assert.ok(terms.get(chinese) >= S.FLOOR); assert.ok(near(terms.get(english), 0.7));
  // A question in English alone gets no addition: its step reaches Chinese texts with terms in them.
  assert.ok(valuesOf(S, english, [[jargon.replace('报 connection refused，', '一直连不上，要先'), 0.7]]).values().next().value < S.FLOOR + 0.05);
  // A file of the previews of 3.3 does not know the bit. The text may not be lost there either.
  assert.ok(valuesOf(S, chinese, [[jargon, 0.75, 1]]).get(jargon) >= 0.75 - 0.004);
});

test('a question takes one step towards the other language, and only passages of that language are compared with it', () => {
  const S = passages(), ENGLISH = S.markOf('English text'), CHINESE = S.markOf('这是中文');
  const vector = Array.from({ length: 768 }, (_, k) => Math.sin(k * k)), dot = (a, b) => a.reduce((sum, value, k) => sum + value * b[k], 0);
  // other: where the question stands after its step, of length one like the question itself.
  const asked = (values, mark) => { const one = S.question(values, mark); return { ...one, other: Array.from(one.own, (value, k) => (value + one.way * S.TOWARDS[k]) / one.length) }; };
  const english = asked(vector, ENGLISH), chinese = asked(vector, CHINESE);
  for (const one of [english, chinese]) for (const side of [Array.from(one.own), one.other]) { assert.equal(side.length, S.DIMS); assert.ok(Math.abs(dot(side, side) - 1) < 1e-5); }
  assert.deepEqual(Array.from(english.own), Array.from(chinese.own));
  // About a quarter of the length of a question, and in opposite directions: from English to Chinese, and back.
  const step = one => one.other.map((value, k) => value - one.own[k]), size = one => Math.sqrt(dot(step(one), step(one)));
  for (const one of [english, chinese]) assert.ok(size(one) > 0.2 && size(one) < 0.3, String(size(one))); assert.ok(dot(step(english), step(chinese)) < 0);
  const back = asked(english.other, CHINESE).other; assert.ok(dot(back, english.own) > 0.99, 'there and back again');
  // The same numbers once as a Chinese passage and once as an English one.
  const row = (n, mark, values) => ({ key: crypto.createHash('sha256').update('k' + n).digest('hex'), sha: crypto.createHash('sha256').update('t' + n).digest('hex'), mark, place: n, codes: S.compress(Array.from(values)) });
  const nearest = (question, asked, rows) => { const found = S.nearest(S.unpack(S.pack(rows, { sessionId: 's', space: 'x', basis: 'a'.repeat(64), complete: true }), 's', 'x'), question, asked); return new Map(found.best.map(one => [one.n, one.value])); };
  const values = nearest(english, ENGLISH, [row(0, CHINESE, english.other), row(1, ENGLISH, english.other), row(2, ENGLISH, english.own)]);
  assert.ok(values.get(0) > 0.999); assert.ok(values.get(2) > 0.999); assert.ok(values.get(1) < 0.98);
  const other = nearest(chinese, CHINESE, [row(0, ENGLISH, chinese.other), row(1, CHINESE, chinese.other), row(2, CHINESE, chinese.own)]);
  assert.ok(other.get(0) > 0.999); assert.ok(other.get(2) > 0.999); assert.ok(other.get(1) < 0.98);
});

test('a candidate that is being written leaves alone and takes no other with it', async t => {
  let shown = 0; const { f, say, related, ready, ids } = await setup(t, { fixture: { observeProjectSource: async () => { shown++; } } }); for (const id of ['A', 'B', 'C', 'D']) await say(id, 'near ' + id); await ready();
  // A is written while all four are being checked.
  const write = id => f.storeState.sessionDiskWriteSeq.set(id, (f.storeState.sessionDiskWriteSeq.get(id) || 0) + 1);
  let once = true; const accepts = async id => { if (id === 'A' && once) { once = false; await sleep(20); write('A'); } else await sleep(40); return true; };
  const value = await related(undefined, 10, null, { accepts }); assert.equal(value.state, 'ready');
  for (const id of ['B', 'C', 'D']) assert.ok(ids(value).includes(id), id + ' was lost with A');
  // One that already stands in the answer is another matter: then the answer must not go out.
  let seen = 0; shown = 0; const standing = async () => { for (let n = 0; n < 200 && shown < 3; n++) await sleep(20); await sleep(150); };
  await assert.rejects(related(undefined, 10, null, { accepts: async id => { if (++seen === 4) { await standing(); for (const one of ['A', 'B', 'C', 'D']) if (one !== id) write(one); } return true; } }), error => /source_changed/.test(error.code));
});

test('a conversation whose text could not be read yet does not count as prepared, and is prepared later', async t => {
  const f0 = { failing: true }, { f, say, related, ids } = await setup(t, { before: f => { const make = f.context.createSessionFullTextSource; f.context.createSessionFullTextSource = () => { const source = make(); return { ...source, scan: async (id, visit, options) => { if (id === 'Big' && f0.failing) throw Object.assign(Error('busy disk'), { code: 'EBUSY' }); return source.scan(id, visit, options); } }; }; } });
  await say('Small', 'near one'); await say('Big', 'near two, a very large conversation');
  let value; for (let n = 0; n < 60; n++) { await f.ui('zzzz').catch(() => {}); value = await related(); if (value.count?.prepared === 1) break; await sleep(100); }
  assert.deepEqual(ids(value), ['Small']); assert.equal(value.count.prepared, 1); assert.equal(value.count.sessions, 2, 'the page says that one of two has been compared');
  f0.failing = false; await say('Big', 'near two, a very large conversation');
  for (let n = 0; n < 100; n++) { await f.ui('zzzz').catch(() => {}); value = await related(); if (value.count?.prepared === 2) break; await sleep(100); }
  assert.deepEqual(ids(value).sort(), ['Big', 'Small']); assert.ok(fs.existsSync(vectorFile(f, 'Big')));
});

test('and it is prepared although nobody names it and nothing in the library changes, however often that failed before', async t => {
  const f0 = { failing: true }, { f, say, related, idle, ids } = await setup(t, { before: f => { const make = f.context.createSessionFullTextSource; f.context.createSessionFullTextSource = () => { const source = make(); return { ...source, scan: async (id, visit, options) => { if (id === 'Big' && f0.failing) throw Object.assign(Error('busy disk'), { code: 'EBUSY' }); return source.scan(id, visit, options); } }; }; } });
  await say('Small', 'near one'); await say('Big', 'near two, a very large conversation'); const later = f.stopClock();
  let value; for (let n = 0; n < 1500; n++) { value = await related(); await sleep(40); if (value.count?.prepared === 1 && idle()) break; later(6000); }     // idle: it has given up
  assert.ok(idle()); assert.deepEqual(ids(value), ['Small']); assert.equal(value.count.prepared, 1);
  f0.failing = false; later(20 * 60e3);     // by then the text, too, is tried again
  for (let n = 0; n < 1500; n++) { value = await related(); if (value.count?.prepared === 2) break; await sleep(60); }
  assert.deepEqual(ids(value).sort(), ['Big', 'Small']);
});

test('what is near and contains the words is said to stand above', async t => {
  const { say, related, ready, ids } = await setup(t); await say('Far', 'weather'); await say('Lamp', 'near: the green lamp is here'); await ready();
  const lamp = await related('green lamp'); assert.equal(lamp.state, 'ready'); assert.deepEqual(ids(lamp), []); assert.equal(lamp.count.above, 1);
});

test('empty is only said when everything was compared', async t => {
  const { f, say, related, ready } = await setup(t); for (let n = 0; n < 9; n++) await say('Far' + n, 'weather ' + n); assert.equal((await ready()).state, 'ready');
  // No time to compare: every file of numbers takes longer than it should.
  f.hooks.maintenanceResume(f.hooks.maintenancePause()); let now = Date.now(); f.context.Date = class extends Date { static now() { return now; } };
  const read = f.context.WorkDataStore.createText; f.context.WorkDataStore = { ...f.context.WorkDataStore, createText: options => { const made = read(options); return { ...made, read: async () => { if (options.file().endsWith('vectors.json')) now += 2500; return made.read(); } }; } };
  const late = await related('another question'); assert.equal(late.state, 'timeout', JSON.stringify(late)); assert.ok(late.count.unsearched > 0); assert.ok(late.count.prepared <= late.count.sessions - late.count.unsearched);
});

test('the numbers do not stay in memory after ten quiet minutes, whoever loaded them', async () => {
  const passages = vm.runInNewContext(actual('13ao-session-related.js') + '\nSessionPassages;', { require, Buffer });
  const vector = Array.from({ length: 768 }, (_, n) => Math.sin(n)), row = n => ({ key: crypto.createHash('sha256').update('k' + n).digest('hex'), sha: crypto.createHash('sha256').update('t' + n).digest('hex'), mark: 0, place: n, codes: passages.compress(vector) });
  const file = sid => passages.pack([row(1), row(2)], { sessionId: sid, space: 'space', basis: '0'.repeat(64), complete: true });
  let timers = [], hold = null; const store = passages.store({ read: async sid => { if (hold) await hold; return file(sid); }, setTimer: work => { timers.push(work); return timers.length; }, clearTimer: () => {} });
  await store.load('A', 'space', false); assert.equal(store.size(), 0, 'the preparation in the background keeps nothing');
  await store.load('A', 'space'); assert.equal(store.size(), 1); assert.equal(timers.length, 1, 'loading alone starts the clock'); timers.at(-1)(); assert.equal(store.size(), 0); assert.equal(store.bytes(), 0);
  // Four at once are all kept; one that is deleted while its file is being read is not.
  await Promise.all(['A', 'B', 'C', 'D'].map(sid => store.load(sid, 'space'))); assert.equal(store.size(), 4); store.clear();
  let go; hold = new Promise(resolve => { go = resolve; }); const loading = store.load('A', 'space'); store.evict('A'); go(); assert.ok(await loading); assert.equal(store.size(), 0);
});

test('the largest file stays within what 3.2.1 accepts after a step back', () => {
  const passages = vm.runInNewContext(actual('13ao-session-related.js') + '\nSessionPassages;', { require, Buffer }), codes = passages.compress(Array.from({ length: 768 }, (_, n) => Math.cos(n)));
  const rows = Array.from({ length: passages.PASSAGES_PER_SESSION }, (_, n) => ({ key: crypto.createHash('sha256').update('k' + n).digest('hex'), sha: crypto.createHash('sha256').update('t' + n).digest('hex'), mark: 1, place: 1e6 + n, codes }));
  const value = passages.pack(rows, { sessionId: 'S', space: 'space', basis: '0'.repeat(64), complete: true });
  const size = Buffer.byteLength(JSON.stringify(value)); assert.ok(size <= passages.FILE_BYTES, String(size));
  assert.equal(passages.FILE_BYTES, 8 * 1024 * 1024);
});

test('a new message without numbers makes its conversation count as not prepared', async t => {
  const { f, model, say, related, ready, ids } = await setup(t); await say('A', 'weather'); await say('B', 'weather too'); await ready();
  model.set('timeout'); await f.put('A', [{ id: 'm', role: 'user', content: 'weather' }, { id: 'n', role: 'user', content: 'near this topic' }], { head: { title: 'A', kind: 'mission', cwd: f.directory } });
  const indexed = async () => { for (let n = 0; n < 100; n++) { if ((await f.ui('near this topic')).results.length) return; await sleep(20); } throw Error('not indexed'); }; await indexed();
  const now = await related(); assert.ok(now.state !== 'ready' || now.count.prepared === 1, JSON.stringify(now));
  model.set('ready'); const value = await ready(); assert.deepEqual(ids(value), ['A']);
});

test('numbers that could not be written for a moment are made again, without a change anywhere else', async t => {
  const { f, say, related, ids } = await setup(t); let failed = 0; const make = f.context.WorkDataStore.createText;   // a virus scanner holds the file
  f.context.WorkDataStore = { ...f.context.WorkDataStore, createText: options => { const made = make(options); return { ...made, write: async (...given) => { if (/[\\/]A[\\/]vectors\.json$/.test(options.file()) && failed < 2) { failed++; throw Object.assign(Error('in use'), { code: 'EPERM' }); } return made.write(...given); } }; } };
  await say('A', 'near this topic'); await say('B', 'weather'); const later = f.stopClock(); let value;
  // Many questions in the same moment do not use up the attempts: the file is still held.
  for (let n = 0; n < 1500 && !(failed && value.count?.prepared === 1); n++) { await f.ui('zzzz'); value = await related(); await sleep(40); }
  for (let n = 0; n < 20; n++) { value = await related(); await sleep(20); } assert.equal(failed, 1); assert.equal(value.count.prepared, 1);
  for (let n = 0; n < 1500 && value.count.prepared < 2; n++) { if (n % 5 === 0) later(6000); value = await related(); await sleep(40); } assert.equal(failed, 2); assert.deepEqual(ids(value), ['A']);
});

test('a refused passage does not take the literal answer of the same request with it', async t => {
  // observation_recall asks both groups in one scope. The words stand in the name, and the nearest passage may not be shown.
  const { f, say, ready } = await setup(t); await say('Lamp', 'near this topic', { title: 'budget lamp' }); await ready();
  const seen = await f.ui('budget lamp', null, async () => { const words = await f.hooks.search('budget lamp', 1); assert.equal(words.results.length, 1); const near = await f.hooks.related('budget lamp', 1, { accepts: async () => false }); return { ...words, near: near.results }; });
  assert.equal(seen.results[0].id, 'Lamp'); assert.equal(seen.near.length, 0);
});

test('the text index does not fail over the file of the numbers', async t => {
  const { f, say, related, ready, ids } = await setup(t); await say('A', 'weather'); await ready();
  const make = f.context.WorkDataStore.createText; f.context.WorkDataStore = { ...f.context.WorkDataStore, createText: options => { const made = make(options); return !options.file().endsWith('vectors.json') ? made : { ...made, write: async () => { throw Object.assign(Error('locked'), { code: 'EPERM' }); }, replace: async () => { throw Object.assign(Error('locked'), { code: 'EPERM' }); } }; } };
  await f.put('A', [{ id: 'm', role: 'user', content: 'weather' }, { id: 'n', role: 'user', content: 'a green lamp' }], { head: { title: 'A', kind: 'mission', cwd: f.directory } });
  const value = await f.ui('green lamp'); assert.deepEqual(ids(value), ['A']); assert.equal(value.coverage.pendingSessions, 0);
  const near = await related(); assert.equal(near.count.prepared, 0, 'its new message has no numbers yet');
});

test('many near ones that contain the words: that is said, and not that there was no time', async t => {
  const { f, say, related, ready, ids } = await setup(t); for (let n = 0; n < 30; n++) await say('L' + n, 'near: the green lamp ' + n); await say('W', 'near: the green lamp, being written'); await ready();
  f.storeState.sessionDeleteTombstones.set('W', 1);
  const value = await related('green lamp', 1); assert.equal(value.state, 'ready', JSON.stringify(value)); assert.deepEqual(ids(value), []); assert.ok(value.count.above >= 24);
  // Those of another project are passed over without being read, so they do not use up the ones that are looked at.
  f.storeState.sessionDeleteTombstones.delete('W'); await say('Mine', 'only half of it', { cwd: 'C:/mine' }); await ready(); assert.deepEqual(ids(await related('some other question', 1, f.projectKey('C:/mine'))), ['Mine']);
});

test('files of the 3.3 previews do not know which texts hold both scripts: they serve as they are, and learn it without the model', async t => {
  const { f, model, say, ready, ids } = await setup(t, { model: { score: (query, text) => /413/.test(text) ? 0.76 : 0.1 } }); await say('Upload', 'nginx 返回 413 Request Entity Too Large，再 reload'); await say('Far', 'weather'); await ready();
  const file = vectorFile(f, 'Upload'), read = () => JSON.parse(fs.readFileSync(file, 'utf8')), now = read(), marks = Buffer.from(now.marks, 'base64'); assert.ok(marks.some(mark => mark & 4)); assert.equal(now.complete, true);
  const { scripts, ...old } = now; assert.equal(scripts, 1); old.marks = Buffer.from(marks.map(mark => mark & 3)).toString('base64');
  const S = passages(), entry = S.unpack(old, 'Upload', old.space); assert.equal(entry.complete, true); assert.equal(entry.count, now.count, 'read like any other');
  const before = model.calls(); const paused = f.hooks.maintenancePause(); fs.writeFileSync(file, JSON.stringify(old)); await f.hooks.maintenanceResume(paused);
  const value = await ready(); assert.deepEqual(ids(value), ['Upload']);
  for (let n = 0; n < 200 && read().scripts !== 1; n++) await sleep(25);
  assert.deepEqual([read().scripts, read().marks, read().codes === now.codes], [1, now.marks, true]); assert.ok(model.calls() - before <= 1, 'only the question was encoded: ' + (model.calls() - before));
});

test('a whole question: a conversation that only shares some words with it has to be near as well; everything else stays as it was', async t => {
  const { f, model, say, related, ready } = await setup(t, { model: { score: (query, text) => /fairly/.test(text) ? 0.69 : /near/.test(text) ? 0.95 : 0.2 } });
  await say('Words', 'the garden, the fence, and nothing else'); await say('Close', 'fairly close: garden fence'); await say('Far', 'weather'); await ready();
  const some = value => Array.from(value.some || [], row => row.id).sort(), question = 'What did we decide about the garden fence?';
  const words = await f.ui(question); assert.deepEqual(some(words), ['Close', 'Words']); assert.equal(words.asks, true);
  const near = await related(question); assert.equal(near.state, 'ready'); assert.deepEqual(Array.from(near.far), ['Words'], 'only what the asker has been given already is named');
  assert.equal((await related('When was the garden fence decided on?')).far, undefined, 'nobody was given a hint for this one');
  const short = await f.ui('garden fence repair'); assert.deepEqual(some(short), ['Close', 'Words']); assert.equal(short.asks, undefined); assert.equal((await related('garden fence repair')).far, undefined, 'a few words to look for are no question');
  const again = 'Who is going to paint the garden fence?'; await f.ui(again); model.set('loading'); assert.deepEqual([(await related(again)).state, (await related(again)).far], ['loading', undefined]);
  model.set('ready'); f.changeConfig({ semanticRetrievalV1: false }); assert.deepEqual([(await related(again)).state, (await related(again)).far], ['off', undefined]);
});
