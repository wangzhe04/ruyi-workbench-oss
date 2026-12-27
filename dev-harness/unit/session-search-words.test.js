'use strict';
// The first group of the conversation search, 「包含这些词」. What it promises: every row contains the words, no conversation that
// contains them is missing from rows and total, the model has no say in it, and what was found is shown when time runs out.
// The checker below has code of its own on purpose. It must not use 06h1, or it would repeat its mistakes.
const { test } = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const { fixture: timed, actual } = require('../lib/fulltext-consumer-fixture');
// Nothing here may depend on how fast the computer is. Where time matters, the test moves the clock itself.
const fixture = async options => { const f = await timed(options); f.stopClock(); return f; };
const { installModel } = require('../lib/session-search-model');

const words = vm.runInNewContext(actual('06h1-search-words.js') + '\nSearchWords;', { Intl });
const tier = (query, text) => words.tier(words.plan(query), words.fold(text));

test('what counts as a word, and what contains it', () => {
  const cut = query => Array.from(words.wordsOf(query));
  assert.deepEqual(cut('蓝海湾 价格'), ['蓝海湾', '价格']);
  assert.deepEqual(cut('上海供应商报价'), ['上海', '供应商', '报价'], 'a long Chinese run is cut, a suffix stays with its word');
  assert.deepEqual(cut('预算是多少'), ['预算'], 'question words are not words to look for');
  assert.deepEqual(cut('猫 狗'), ['猫', '狗'], 'single characters that were typed count');
  assert.deepEqual(cut('What is the budget for the lamp?'), ['budget', 'lamp']);
  assert.deepEqual(cut('the session search'), ['the', 'session', 'search'], 'no question: every typed word counts');
  assert.deepEqual(cut('src/app.js C++ .env'), ['src/app.js', 'C++', '.env']);
  assert.equal(tier('蓝海湾 价格', '蓝海酒店靠近海湾，价格另议'), 2, 'pairs of characters are not the word');
  assert.equal(tier('蓝海湾 价格', '价格：蓝海湾 三晚'), 1);
  assert.equal(tier('plan B', 'the plan is fine'), 2);
  assert.equal(tier('plan B', 'We take plan B'), 0);
  assert.equal(tier('cat food', 'category of seafood'), 2, 'a word begins where a word begins');
  assert.equal(tier('cat food', 'Food for the CAT'), 1);
  assert.equal(tier('猫 狗', '狗和猫都在'), 1);
  assert.equal(tier('ｃａｆé', 'the CAFÉ is open'), 0, 'width and case do not matter');
  assert.equal(tier('cat', 'the concat result'), 1, 'inside a word: found, but after the others');
  assert.equal(tier('cat', 'the concat of a cat'), 0);
  assert.equal(tier('blue', 'nothing here'), -1);
});

test('a whole question is told from a few words to look for', () => {
  for (const text of ['What did we decide about the garden fence?', 'Is there anyone who cannot eat fish', 'the green one, or was it blue?', '为什么接口返回 502', '定时任务为什么没有跑', '新同事的电脑配多大内存', 'Kafka 消费 stuck 怎么恢复的', '钥匙放在哪里了']) assert.equal(words.wholeQuestion(text), true, text);
  for (const text of ['garden fence repair', '证书 续期', 'nginx 413', 'why slow', '谁请假', '数据库连接数用完了', 'the certificate has expired and nobody renewed it', '几乎没有命中的结果', '']) assert.equal(words.wholeQuestion(text), false, text);
});

test('a code has to match completely, and a row without it is not even a hint', () => {
  const identify = vm.runInNewContext(actual('06ha-semantic-retrieval.js') + '\nSemanticRetrieval.structuredIds;', { require, Buffer });
  const of = (query, text) => words.tier(words.plan(query, identify), words.fold(text));
  assert.equal(of('k8s-prod-1 restart', 'restart of k8s-prod-17'), -1);
  assert.equal(of('k8s-prod-1 restart', 'k8s-prod-1: restart done'), 1);
  assert.equal(of('k8s-prod-1 restart', 'k8s-prod-1 is quiet'), 2);
  // The meaning is not asked for a code. So the code alone has to lead to the thread, in whatever language the question is.
  const incident = 'What caused incident ZX-7194 last week?'; assert.equal(of(incident, '事故 ZX-7194 是证书过期引起的。'), 2);
  assert.equal(of(incident, '事故 ZX-7195 是证书过期引起的。'), -1); assert.equal(of(incident, 'The incident last week was caused by ZX-7195'), -1, 'three words, but another code');
  assert.equal(of('How do OP-12 and OP-14 differ?', 'OP-12 是旧的'), -1, 'one of two codes is not enough'); assert.equal(of('How do OP-12 and OP-14 differ?', 'OP-12 是旧的，OP-14 是新的'), 2);
  assert.equal(of('OP-12', 'OP-123 is wrong'), -1); assert.equal(of('OP-12', 'OP-123 is wrong, take OP-12.'), 0);
  assert.deepEqual({ ...words.phraseAt(words.plan('OP-12', identify), words.fold('OP-123 is wrong, take OP-12.')) }, { at: 22, inside: false }, 'the place is the complete code');
});

// ── the checker ──
const flat = text => String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
const latin = char => /[a-z0-9]/.test(char || '');
function holds(text, word) {
  const hay = flat(text), needle = flat(word);
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    if (!latin(needle[0]) || !latin(hay[at - 1]) && (needle.length > 2 || !latin(hay[at + needle.length]))) return true;
  }
  return false;
}
const containsAll = (texts, phrase, list) => texts.some(text => flat(text).includes(flat(phrase)) || list.every(word => holds(text, word)));

function random(seed) { let state = seed; return n => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor(state / 2147483648 * n); }; }
const VOCABULARY = ['预算', '合同', '灯具', '供应商', '会议', '仓库', '苔藓', 'lamp', 'lamps', 'budget', 'mail', 'email', 'B', 'plan', '12', '2026', '蓝海湾', '海湾'];
async function library(f, seed, conversations) {
  const next = random(seed), all = new Map();
  for (let n = 0; n < conversations; n++) {
    const say = () => Array.from({ length: 1 + next(6) }, () => VOCABULARY[next(VOCABULARY.length)]).join(next(2) ? ' ' : '，');
    // Some messages are longer than one stored piece, so that words stand at the seams.
    const messages = Array.from({ length: 1 + next(4) }, (_, i) => ({ id: 'm' + i, role: 'user', turnSeq: i + 1, content: next(5) ? say() : 'x'.repeat(4000 + next(90)) + ' ' + say() + ' ' + 'y '.repeat(next(2300)) + say() }));
    const head = { title: say(), summary: next(2) ? say() : '', kind: 'mission', cwd: 'C:/w/place', updatedAt: new Date(Date.UTC(2026, 0, 1 + n)).toISOString() };
    await f.put('S' + String(n).padStart(3, '0'), messages, { head });
    all.set('S' + String(n).padStart(3, '0'), { messages, head });
  }
  return all;
}

test('over random libraries: every row contains the words and no conversation is missing', async t => {
  for (const seed of [11, 22]) {
    const f = await fixture(); t.after(() => f.close());
    const all = await library(f, seed, 14), next = random(seed * 7);
    for (let round = 0; round < 12; round++) {
      const list = [...new Set(Array.from({ length: 1 + next(3) }, () => VOCABULARY[next(VOCABULARY.length)]))], query = list.join(' ');
      if (query.length < 2) continue;
      const value = await f.ui(query, null, () => f.hooks.search(query, 50));
      const expected = [...all].filter(([, one]) => containsAll([...one.messages.map(m => m.content), one.head.title + '\n' + one.head.summary + '\n' + one.head.cwd], query, list)).map(([id]) => id);
      assert.deepEqual(Array.from(value.results, row => row.id).sort(), expected.sort(), `seed ${seed}: ${query}`);
      assert.equal(value.total, expected.length, query);
      assert.equal(value.coverage.complete, true);
      for (const row of value.some || []) assert.ok(!expected.includes(row.id), 'a hint is never a literal hit: ' + query);
    }
  }
});

test('the typed words are found when they look like a question for a number', async t => {
  const f = await fixture(); t.after(() => f.close()); const model = installModel(f);
  await f.put('Exact', [{ id: 'm', role: 'user', content: '预算是多少 这件事还没有人回答' }], { head: { title: '开会' } });
  await f.put('Other', [{ id: 'm', role: 'user', content: '今天下雨' }], { head: { title: '天气' } });
  assert.deepEqual(Array.from((await f.ui('预算是多少')).results, row => row.id), ['Exact']);
  assert.equal(model.asked(), 0, 'the model is not asked');
});

test('the group is the same whatever the model does', async t => {
  const f = await fixture(); t.after(() => f.close()); const model = installModel(f);
  await library(f, 5, 20);
  const shown = async query => { const value = await f.ui(query); return JSON.stringify([value.total, value.results.map(row => [row.id, row.snippet, row.reference?.messageId, row.match])]); };
  for (const query of ['预算', 'plan B', '灯具 合同', 'email']) {
    model.set('ready'); const ready = await shown(query);
    for (const mode of ['loading', 'unavailable', 'timeout', 'throws']) { model.set(mode); assert.equal(await shown(query), ready, query + ' / ' + mode); }
    model.set('ready'); f.changeConfig({ semanticRetrievalV1: false }); assert.equal(await shown(query), ready, query + ' / off'); f.changeConfig({ semanticRetrievalV1: true });
  }
});

test('order: the phrase in the name, the phrase, all words, the folder; newest first in each', async t => {
  const f = await fixture(); t.after(() => f.close()); let day = 1;
  const put = (id, content, head) => f.put(id, [{ id: 'm', role: 'user', content }], { head: { title: 'x', updatedAt: new Date(Date.UTC(2026, 0, day++)).toISOString(), ...head } });
  await put('NameOld', 'n', { title: 'green lamp' }); await put('PhraseOld', 'the green lamp'); await put('WordsOld', 'lamp, green');
  await put('NameNew', 'n', { title: 'my green lamp' }); await put('PhraseNew', 'green lamp'); await put('WordsNew', 'a lamp that is green'); await put('Folder', 'nothing', { cwd: 'C:/work/green lamp' });
  const value = await f.ui('green lamp');
  assert.deepEqual(Array.from(value.results, row => row.id), ['NameNew', 'NameOld', 'PhraseNew', 'PhraseOld', 'WordsNew', 'WordsOld', 'Folder']);
  assert.equal(value.total, 7);
});

test('more hits than rows: the total says so, and the first rows stay the first', async t => {
  const f = await fixture(); t.after(() => f.close());
  for (let n = 0; n < 12; n++) await f.put('S' + n, [{ id: 'm', role: 'user', content: 'copper wire' }], { head: { title: 'x', updatedAt: new Date(Date.UTC(2026, 0, 1 + n)).toISOString() } });
  const value = await f.ui('copper', null, () => f.hooks.search('copper', 5));
  assert.deepEqual(Array.from(value.results, row => row.id), ['S11', 'S10', 'S9', 'S8', 'S7']); assert.equal(value.total, 12);
});

test('some of the words: apart, only when few conversations hold all of them', async t => {
  const f = await fixture(); t.after(() => f.close());
  await f.put('Half', [{ id: 'm', role: 'user', content: 'red apples and pears' }], { head: { title: 'fruit' } });
  await f.put('Name', [{ id: 'm', role: 'user', content: 'nothing' }], { head: { title: 'apples in spring' } });
  await f.put('None', [{ id: 'm', role: 'user', content: 'nothing' }], { head: { title: 'weather' } });
  const value = await f.ui('apples bananas');
  assert.equal(value.results.length, 0); assert.equal(value.total, 0);
  assert.deepEqual(Array.from(value.some, row => row.id).sort(), ['Half', 'Name']);
  assert.ok(value.some.every(row => row.match === 'some'));
  assert.equal((await f.ui('apples')).some, undefined, 'one word: all or nothing');
});

test('time runs out in the middle: what was found is there, and the next request goes on from there', async t => {
  const f = await fixture(); t.after(() => f.close());
  let now = Date.now(), slow = false; f.context.Date = class extends Date { static now() { return now; } };
  for (let n = 0; n < 9; n++) await f.put('S' + n, [{ id: 'm', role: 'user', content: 'copper wire ' + n }], { head: { title: 'x', updatedAt: new Date(Date.UTC(2026, 0, 1 + n)).toISOString() } });
  assert.equal((await f.ui('copper')).total, 9);
  // From here on every conversation costs 1.4 seconds to read. The request has eleven for reading.
  const read = f.context.WorkDataStore.createText, store = { ...f.context.WorkDataStore, createText: options => { const made = read(options); return { ...made, read: async () => { if (slow && options.file().endsWith('manifest.json')) now += 1400; return made.read(); } }; } };
  f.context.WorkDataStore = store; slow = true;
  const seen = new Set(); let total = 0, from = '', parts = 0;
  for (; parts < 9; parts++) {
    const value = await f.ui('copper', null, () => f.hooks.search('copper', 50, { from }));
    assert.equal(value.reason, undefined); for (const row of value.results) seen.add(row.id); total += value.total;
    if (!value.next) break;
    assert.equal(value.partial, true); assert.ok(value.coverage.unsearchedSessions > 0); assert.equal(value.coverage.complete, false); assert.notEqual(value.next, from); from = value.next;
  }
  assert.ok(parts > 0, 'the time did run out'); assert.equal(seen.size, 9); assert.equal(total, 9, 'no conversation is counted twice');
});

// A library whose conversations are read slowly, on a clock of its own: S0 is the newest. Every reading of a list costs time.
async function slowLibrary(t, count, text) {
  const f = await fixture(); t.after(() => f.close());
  let now = Date.UTC(2026, 5, 1); const slow = { on: false, list: 1400, scan: () => 0 }; f.context.Date = class extends Date { constructor(...given) { super(...(given.length ? given : [now])); } static now() { return now; } };
  const make = f.context.createSessionFullTextSource; f.context.createSessionFullTextSource = () => { const source = make(); return { ...source, scan: async (id, visit, options) => { const value = await source.scan(id, visit, options); if (slow.on) now += slow.scan(id); options?.check?.(); return value; } }; };
  const put = (id, content, at) => f.put(id, [{ id: 'm', role: 'user', content }], { head: { title: 'x', updatedAt: new Date(at).toISOString() } });
  for (let n = 0; n < count; n++) await put('S' + n, text(n), Date.UTC(2026, 0, 100 - n));
  const read = f.context.WorkDataStore.createText; f.context.WorkDataStore = { ...f.context.WorkDataStore, createText: options => { const made = read(options); return { ...made, read: async () => { if (slow.on && options.file().endsWith('manifest.json')) now += slow.list; return made.read(); } }; } };
  const search = from => f.ui('copper', null, () => f.hooks.search('copper', 50, { from })), ids = value => Array.from(value.results, row => row.id);
  return { f, slow, put, search, ids, newest: () => Date.UTC(2026, 3, 30) };
}

test('going on later: a conversation that moved to the top or disappeared meanwhile makes none be left out', async t => {
  const { f, slow, put, search, ids, newest } = await slowLibrary(t, 12, n => 'copper wire ' + n);
  assert.equal((await search()).total, 12); slow.on = true;
  const first = await search(); assert.ok(first.next, 'the time did run out'); const listed = ids(first); assert.ok(!listed.includes('S10') && listed.includes('S0'));
  slow.on = false;
  await put('S10', 'copper wire, written again', newest());                 // was still to come, and is now the newest
  await put('S0', 'copper wire, this one too', newest() + 1000);          // had been counted already
  f.catalog.splice(f.catalog.indexOf('S1'), 1);                             // one that had been searched is gone
  await f.ui('zzzz'); let total = first.total, from = first.next; const seen = new Set(listed);
  slow.on = true;
  for (let parts = 0; from && parts < 12; parts++) { const value = await search(from); assert.equal(value.reason, undefined); for (const row of value.results) { if (row.moved && !seen.has(row.id)) total++; seen.add(row.id); } total += value.total; from = value.next; }
  assert.equal(from, undefined); assert.equal(seen.size, 12, [...seen].join()); assert.equal(total, 12, 'S0 is not counted twice, S10 is counted once');
});

test('the way in groups does not mistake the place in the library for one among its few', async t => {
  const { f, slow, search } = await slowLibrary(t, 12, n => n > 7 ? 'copper wire ' + n : 'rain');
  assert.equal((await search()).total, 4); slow.on = true; const place = (await search()).next; slow.on = false; assert.ok(place);
  let refused = false; const open = (limits, work) => { const { req, res } = f.request(); return f.hooks.withUI(req, res, null, async () => { if (!limits && !refused) { refused = true; throw Object.assign(Error('x'), { code: 'session_search.source_changed' }); } return work(); }, limits); };
  const value = await f.hooks.settled(open, async () => f.hooks.emitUI(await f.hooks.withSearchTotals(() => f.hooks.search('copper', 50, { from: place })), one => one), 'copper', {});
  assert.ok(refused); assert.equal(value.results.length, 4); assert.equal(value.total, 4); assert.equal(value.whole, true, 'so the page takes this total for the whole library'); assert.equal(value.next, undefined);
});

test('known hits are shown although there was no time left to look at the attachments and unread parts of all others', async t => {
  const { f, slow, search, ids } = await slowLibrary(t, 16, n => n < 8 ? 'copper wire ' + n : 'rain ' + n);
  assert.equal((await search()).results.length, 8);
  // Nothing is remembered about what was read before, as after a start of the program. Every full reading takes nearly a second.
  for (let n = 0; n < 16; n++) f.storeState.sessionDiskWriteSeq.set('S' + n, (f.storeState.sessionDiskWriteSeq.get('S' + n) || 0) + 1);
  Object.assign(slow, { on: true, list: 0, scan: () => 900 }); const value = await search();
  assert.equal(value.reason, undefined); assert.ok(value.results.length > 0); assert.equal(value.total, 8); assert.equal(value.coverage.complete, false, 'and nobody says that everything was looked at');
  assert.ok(value.coverage.unprovenSessions > 0);
  slow.on = false; const again = await search(); assert.equal(ids(again).length, 8); assert.equal(again.coverage.complete, true); assert.equal(again.coverage.unprovenSessions, undefined);
});

test('a tool that waited for a conversation to be read does not lose what it knew before', async t => {
  const { f, slow, put, search } = await slowLibrary(t, 8, n => 'copper wire ' + n);
  assert.equal((await search()).total, 8); await put('New', 'copper too, just written', Date.UTC(2026, 3, 30));
  Object.assign(slow, { on: true, list: 60, scan: id => id === 'New' ? 5500 : 10 });   // reading the new one takes longer than the search has left
  const value = await f.model('copper'); assert.equal(value.reason, undefined); assert.ok(value.results.length >= 8, value.results.length + ' of 8 known hits');
});

test('a conversation that waits to be read again is named to the page, and to nobody else', async t => {
  const f = await fixture(); t.after(() => f.close()); const put = (id, content) => f.put(id, [{ id: 'm', role: 'user', content }], { head: { title: 'x', kind: 'mission', cwd: 'C:/work' } }), ids = value => Array.from(value.results, row => row.id).sort();
  await put('A', 'copper wire'); await put('B', 'copper pipe'); await put('C', 'copper pot'); const before = await f.ui('copper'); assert.deepEqual(ids(before), ['A', 'B', 'C']); assert.equal(before.rereading, undefined);
  f.changeConfig({ sessionSearchIndexPausedV1: true });      // nobody reads anything again
  await put('A', 'copper wire, and more was said'); await put('New', 'copper too');
  for (const name of ['C.json', 'C.messages.ndjson']) fs.rmSync(path.join(f.sessions, name)); await f.hooks.retireSession('C');
  const value = await f.ui('copper'); assert.deepEqual(ids(value), ['B']); assert.deepEqual([...value.rereading], ['A'], 'not the new one, not the deleted one');
  assert.equal((await f.model('copper')).rereading, undefined);
  assert.equal((await f.ui('copper', f.projectKey('C:/elsewhere'))).rereading, undefined, 'another project is not even named');
  f.changeConfig({ sessionSearchIndexPausedV1: false }); const after = await f.ui('copper'); assert.ok(ids(after).includes('A')); assert.equal(after.rereading, undefined); assert.equal(after.waiting, undefined);
});

test('the page learns whom the number of unread conversations is made of, and a deleted one is not among them', async t => {
  const f = await fixture(); t.after(() => f.close()); const put = (id, title) => f.put(id, [{ id: 'm', role: 'user', content: 'rain' }], { head: { title, kind: 'mission', cwd: 'C:/work' } });
  const remove = async id => { for (const name of [id + '.json', id + '.messages.ndjson']) fs.rmSync(path.join(f.sessions, name)); await f.hooks.retireSession(id); };
  await put('Old', 'weather'); await f.ui('copper'); f.changeConfig({ sessionSearchIndexPausedV1: true });      // nobody reads anything from here on
  await put('New', 'copper'); const seen = await f.ui('copper');
  assert.deepEqual([seen.results.map(row => row.id).join(), seen.coverage.pendingSessions, [...seen.waiting].join()], ['New', 1, 'New'], 'found by its name, its text is not read yet');
  assert.equal((await f.model('copper')).waiting, undefined, 'a tool gets the number only');
  await remove('New'); const after = await f.ui('copper'); assert.deepEqual([after.results.length, after.coverage.pendingSessions, after.waiting], [0, 0, undefined]);
});

test('a conversation too long for one request is named, so that nobody counts it after it was deleted', async t => {
  const { f, slow, search, ids } = await slowLibrary(t, 3, n => 'copper wire ' + n); assert.equal((await search()).total, 3);
  // S0 is the newest, so its list is read first: thirteen seconds, more than the request has for reading.
  let reads = 0; slow.on = true; Object.defineProperty(slow, 'list', { get: () => reads++ ? 0 : 13000 });
  const first = await search(); assert.deepEqual([first.coverage.cutShort, first.cut, first.waiting], [1, 'S0', undefined]);
  const rest = await search(first.next); assert.deepEqual([ids(rest).join(), rest.next, rest.cut, rest.coverage.cutShort], ['S1,S2', undefined, undefined, undefined]);
  reads = 0; const tool = await f.model('copper'); assert.equal(tool.coverage.cutShort, 1); assert.equal(tool.cut, undefined, 'a tool gets the number only');
});

// ── a question about a code ──
async function ticketLibrary(t, mentions, text = n => 'Daily list ' + n + ': ZX-7194 is still open, the rest as usual.') {
  const f = await fixture(); t.after(() => f.close()); let hour = 0; const at = () => new Date(Date.UTC(2026, 0, 1) + hour++ * 3600e3).toISOString(), put = (id, title, content, more = {}) => f.put(id, [{ id: 'm', role: 'user', content }], { head: { title, kind: 'mission', updatedAt: at(), ...more } });
  vm.runInContext(actual('06h9-semantic-policy.js') + '\n' + actual('06ha-semantic-retrieval.js'), f.context);
  await put('Named', 'Incident ZX-7194 cause and repair last week', 'Please look at the thing from yesterday.'); await put('Named2', 'ZX-7194 事故原因', '看一下昨天的事'); await put('Body', 'Notes', 'Incident ZX-7194: an expired certificate caused it.'); await put('Other', 'Notes', 'Incident ZX-7195 last week: the disk was full');
  // Up to 16 that nobody has read yet are read within a request; so a few at a time.
  for (let n = 0; n < mentions; n++) { await put('Day' + String(n).padStart(2, '0'), 'Day ' + n, text(n)); if (n % 10 === 9) await f.ui('zzzz'); }
  return { f, put, some: value => Array.from(value.some || [], row => row.id) };
}
const CAUSE = 'What caused incident ZX-7194 last week?';

test('a code that stands in very many conversations: the one named after it stays, and rows that hold nothing but the code go', async t => {
  const { f, some } = await ticketLibrary(t, 14), value = await f.ui(CAUSE); assert.equal(value.results.length, 0);
  assert.deepEqual(some(value), ['Named', 'Body', 'Named2'], 'four of the words in the name, three in the message, only the code in a name'); assert.equal(value.codeOnly, 14, 'and it says how many are not listed');
  // The daily lists share everyday words with the question: they stay, but in turn with the names.
  const busy = await ticketLibrary(t, 14, n => 'Incident list of last week, part ' + n + ': ZX-7194 is still open.'), crowded = some(await busy.f.ui(CAUSE)); assert.equal(crowded.length, 10); assert.ok(crowded.indexOf('Named') < 2 && crowded.indexOf('Named2') < 4, crowded.join());
  assert.equal(crowded.filter(id => id.startsWith('Day')).length, 8); assert.ok(!some(await busy.f.ui('What caused incident ZX-7196 last week?')).length);
});

test('a code in a few conversations: those that only mention it are listed as well, behind the others', async t => {
  const { f, some } = await ticketLibrary(t, 4); assert.deepEqual(some(await f.ui(CAUSE)), ['Named', 'Body', 'Named2', 'Day03', 'Day02', 'Day01', 'Day00']);
  assert.deepEqual(some(await f.ui('Why does ZX-7194 matter?')).slice(0, 1), ['Named2']); assert.deepEqual(some(await f.ui('ZX-7194')), [], 'the code alone is a literal search');
  // Without the index only names and summaries are searched; the order is the same.
  f.changeConfig({ sessionSearchIndexV1: false }); assert.deepEqual(some(await f.ui(CAUSE)), ['Named', 'Named2']);
});

test('a question about a code gets the same answer while other conversations are being written', async t => {
  for (const mentions of [4, 80]) {
    const { f, some } = await ticketLibrary(t, mentions), quiet = await f.ui(CAUSE), literal = await f.ui('ZX-7194 open', null, () => f.hooks.search('ZX-7194 open', 50)); assert.ok(some(quiet).length > 2);
    const asked = async q => {
      let refused = false; const open = (limits, work) => { const { req, res } = f.request(); return f.hooks.withUI(req, res, null, async () => { if (!limits && !refused) { refused = true; throw Object.assign(Error('x'), { code: 'session_search.source_changed' }); } return work(); }, limits); };
      const value = await f.hooks.settled(open, async () => f.hooks.emitUI(await f.hooks.withSearchTotals(() => f.hooks.search(q, 50)), one => one), q, {}); assert.ok(refused); assert.equal(value.whole, true); return value;
    };
    const busy = await asked(CAUSE); assert.deepEqual(some(busy), some(quiet), mentions + ' mentions'); assert.equal(busy.codeOnly, quiet.codeOnly); assert.equal(quiet.codeOnly, mentions > 10 ? mentions : undefined); assert.equal(busy.results.length, 0); assert.equal(busy.total, 0);
    const again = await asked('ZX-7194 open'); assert.deepEqual([Array.from(again.results, row => row.id).sort(), again.total], [Array.from(literal.results, row => row.id).sort(), literal.total], 'the literal group as before');
  }
});
