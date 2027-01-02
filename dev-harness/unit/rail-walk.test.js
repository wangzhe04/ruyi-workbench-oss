'use strict';
// What a walk through 126 threads found in the list on the left (4.0), as far as pure functions say it: the threads behind the first part, the opened one
// brought into sight, the second line of a search result, the service in a failure sentence, and the name of a thread that has none.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const pub = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const load = name => import(pathToFileURL(path.join(pub, 'js', name)).href);
const words = lang => JSON.parse(fs.readFileSync(path.join(pub, `locales/${lang}.json`), 'utf8'));
const translate = lang => { const table = words(lang); return (key, params = {}) => String(table[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? '')); };
const DAY = 86400000, NOW = new Date(2026, 11, 26, 15, 0).getTime();

test('what was asked for stays asked for; a thread is asked for by name once', async () => {
  const { createOlder, OLDER_PART } = await load('rail-rows.js');
  const older = createOlder();
  assert.equal(older.query(), '');
  older.told(78);
  assert.equal(older.left(), 78);
  older.more(); older.told(18); older.more();
  assert.equal(older.query(), '&older=' + 2 * OLDER_PART);
  assert.deepEqual([older.keep('s1'), older.keep('s1'), older.keep('')], [true, false, false]);
  assert.equal(older.query(), `&older=${2 * OLDER_PART}&with=s1`);
});

test('a part that got no answer is asked for again, and two quick presses ask for one part', async () => {
  const { createOlder, OLDER_PART } = await load('rail-rows.js');
  const older = createOlder();
  older.told(75);
  older.more(); older.more();
  assert.equal(older.asked(), OLDER_PART, 'the first one is still on its way');
  older.told(75, 0);   // an answer to a question from before the press
  older.more();
  assert.equal(older.asked(), OLDER_PART);
  older.told(15);
  older.more();
  assert.equal(older.asked(), 2 * OLDER_PART);
});

test('a failure that came with an older part is not counted on top', async () => {
  const { createQuietRail } = await load('rail-rows.js');
  const rail = createQuietRail({ el: () => null, t: key => key, byId: () => null, line: () => null, reconcile: () => {}, stateOf: row => row.state, agoOf: () => '' });
  const row = more => ({ sessionId: 's', state: 'stopped', turnSeq: 2, seenTurnSeq: 1, updatedAt: new Date(NOW - 30 * DAY).toISOString(), lastTurn: { seq: 2, ok: false, aborted: false }, ...more });
  assert.equal(rail.sums([row()]).fail, 1);
  assert.equal(rail.sums([row(), row({ older: true }), row({ older: true })]).fail, 1);
  assert.equal(rail.sums([row({ older: true, state: 'running' })]).run, 1, 'one that runs again counts wherever it came from');
});

test('before the person has touched the page the list stays at its top, where that is what waits; the thread that is open is not looked for again', async () => {
  const { createReveal } = await load('rail-rows.js');
  let scrolled = 0; const asked = [];
  const pane = { addEventListener() {}, scrollHeight: 2000, clientHeight: 500, parentElement: null, getBoundingClientRect: () => ({ top: 0, bottom: 500 }) };
  const line = id => ({ dataset: { sessionId: id }, parentElement: pane, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 900, bottom: 930 }), scrollIntoView: () => { scrolled++; } });
  const host = { parentNode: pane, querySelectorAll: () => [line('old'), line('next')] }, reveal = createReveal({ now: () => 1e6, fresh: () => true });
  reveal.show(host, 'far', { missing: id => asked.push(id) });
  reveal.show(host, 'old', { missing: id => asked.push(id) });
  assert.deepEqual([scrolled, asked], [0, ['far']], 'one that is not in the list yet is still asked for');
  reveal.show(host, 'old', {});
  assert.equal(scrolled, 0, 'the next drawing does not make the list jump');
  reveal.show(host, 'next', {});
  assert.equal(scrolled, 1, 'the next thread that is opened is shown');
});

test('a scroll bar that is being drawn is the hand of the person; a mouse that only passes is not', async () => {
  const { createReveal } = await load('rail-rows.js');
  const heard = {}, pane = { addEventListener: (kind, run) => { heard[kind] = run; }, scrollHeight: 2000, clientHeight: 500, parentElement: null, getBoundingClientRect: () => ({ top: 0, bottom: 500 }) };
  let time = 10000, scrolled = 0;
  const line = { dataset: { sessionId: 's1' }, parentElement: pane, getClientRects: () => [1], getBoundingClientRect: () => ({ top: 900, bottom: 930 }), scrollIntoView: () => { scrolled++; } };
  const host = { parentNode: pane, querySelectorAll: () => [line] }, reveal = createReveal({ now: () => time });
  reveal.show(host, '');
  heard.pointerdown({}); time += 5000; heard.pointermove({ buttons: 1 });
  reveal.show(host, 's1');
  assert.equal(scrolled, 0, 'five seconds into the drag');
  reveal.forget(); time += 5000; heard.pointermove({ buttons: 0 });
  reveal.show(host, 's1');
  assert.equal(scrolled, 1);
});

test('the opened thread is brought into sight, but not under the person\'s hand and not for its own pressed line', async () => {
  const { createReveal } = await load('rail-rows.js');
  let time = 10000, scrolled = 0, top = 900;
  const pane = { scrollHeight: 2000, clientHeight: 500, parentElement: null, getBoundingClientRect: () => ({ top: 0, bottom: 500 }) };
  const line = { dataset: { sessionId: 's1' }, parentElement: pane, getClientRects: () => [1], getBoundingClientRect: () => ({ top, bottom: top + 30 }), scrollIntoView: how => { assert.equal(how.block, 'nearest'); scrolled++; } };
  const host = { querySelectorAll: () => [line] };
  const reveal = createReveal({ now: () => time });
  assert.equal(reveal.to(host, 'elsewhere'), 'absent');
  reveal.to(host, 's1'); reveal.to(host, 's1');
  assert.equal(scrolled, 1, 'once, not at every redraw');
  reveal.forget(); reveal.seen('s1'); reveal.to(host, 's1');
  assert.equal(scrolled, 1, 'its own line was pressed');
  reveal.forget(); reveal.touched(); reveal.to(host, 's1');
  assert.equal(scrolled, 1, 'the hand is in the list');
  time += 5000; reveal.forget(); top = 100; reveal.to(host, 's1');
  assert.equal(scrolled, 1, 'seen already');
});

test('the second line of a result: folder, day, and the found words marked; a name is not quoted again', async () => {
  const { searchLines, excerptParts } = await load('rail-search.js');
  const el = (tag, cls, text) => ({ tag, cls, kids: text === undefined ? [] : [text], appendChild(one) { this.kids.push(one); }, append(...more) { this.kids.push(...more); } });
  const read = node => typeof node === 'string' ? node : node.kids.map(read).join('');
  const marks = node => typeof node === 'string' ? [] : [...(node.tag === 'mark' ? [read(node)] : []), ...node.kids.flatMap(marks)];
  const t = key => key, row = { title: '九月周报', cwd: 'E:\\客户\\财务', updatedAt: new Date(2026, 2, 5, 9, 0).toISOString() };
  const lines = searchLines({ el, t }, { snippet: '上个月的铜价按均价算', reference: { snippetStart: 100, snippetEnd: 110, matchStart: 104, matchEnd: 106 } }, '', row, '铜价');
  assert.equal(lines.length, 1);
  assert.match(read(lines[0]), /^财务 · (2026\/)?3\/5 · 上个月的铜价按均价算$/);
  assert.deepEqual(marks(lines[0]), ['铜价']);
  const named = searchLines({ el, t }, { snippet: '九月周报' }, '', row, '周报');
  assert.match(read(named[0]), /^财务 · (2026\/)?3\/5$/);
  assert.deepEqual(marks(named[0]), []);
  assert.deepEqual(excerptParts({ snippet: '前面的话很长很长很长很长很长铜价在后面' }, '铜价'), ['…很长很长', '铜价', '在后面']);
});

test('a guess has no found words, and places that no longer fit the text are not used', async () => {
  const { excerptParts, searchLines } = await load('rail-search.js');
  const text = '上次说好先付三成，货到以后再付余下的部分，具体哪一天还要再问一次财务';
  const guess = { snippet: text, reference: { matchKind: 'semantic', snippetStart: 0, snippetEnd: text.length, matchStart: 4, matchEnd: 30 } };
  assert.deepEqual(excerptParts(guess, '账期怎么谈的'), [text, '', '']);
  const late = { snippet: text, reference: { ...guess.reference, matchStart: 20, matchEnd: 30 } };
  assert.deepEqual(excerptParts(late, '账期'), ['…' + text.slice(12), '', ''], 'the beginning is cut as before');
  // A key before the hit was masked on the way: the text is shorter than the places say.
  const masked = { snippet: '密钥 *** 明天把铜价发给我', reference: { snippetStart: 0, snippetEnd: 40, matchStart: 7, matchEnd: 9 } };
  assert.equal(excerptParts(masked, '铜价')[1], '铜价');
  // The old look: the excerpt alone, as it was.
  const el = (tag, cls, said) => ({ tag, kids: said === undefined ? [] : [said], appendChild(one) { this.kids.push(one); }, append(...more) { this.kids.push(...more); } });
  const [line] = searchLines({ el, t: key => key, plain: true }, { snippet: '铜价按均价算', reference: { snippetStart: 0, snippetEnd: 6, matchStart: 0, matchEnd: 2 } }, '', { cwd: 'E:\\甲', updatedAt: new Date(NOW).toISOString() }, '铜价');
  assert.deepEqual(line.kids.filter(Boolean), ['铜价按均价算']);
});

test('while the index is being built and nothing is found yet, one sentence says how far it is', async () => {
  const { sessionSearchNotices } = await load('session-search-state.js');
  const coverage = { complete: false, phase: 'building', indexedSessions: 40, sessions: 129 };
  const none = sessionSearchNotices({ loading: true, results: [], coverage });
  assert.deepEqual(none.map(one => one.key), ['session.searchIndexing']);
  assert.equal(translate('zh-CN')(none[0].key, none[0].params), '暂时没找到，正在建索引（40 / 129）。');
  assert.deepEqual(sessionSearchNotices({ lexicalPreview: true, results: [], coverage }).map(one => one.key), ['session.searchIndexing'], 'the same after the keyword pass found nothing');
  assert.deepEqual(sessionSearchNotices({ loading: true, results: [{ id: 'a' }], coverage }).map(one => one.key), ['session.searchPreparingCoverage']);
  // The old look says it as it always did.
  assert.deepEqual([{ loading: true, results: [], coverage }, { lexicalPreview: true, results: [], coverage }].map(state => sessionSearchNotices(state, { plain: true })[0].key), ['session.searchPreparingCoverage', 'session.searchPreviewEmpty']);
});

test('a failure sentence names the service, and reads right without a name', async () => {
  const { turnSentence } = await load('turn-error.js');
  const zh = translate('zh-CN'), en = translate('en-US'), key = 'error.turn.credit.title';
  assert.equal(turnSentence(zh, key, '公司中转站'), '公司中转站的余额用完了');
  assert.equal(turnSentence(zh, key, ''), '服务商的余额用完了');
  assert.ok(turnSentence(zh, key, 'DeepSeek').startsWith('DeepSeek '), 'a Latin name keeps its space');
  assert.equal(turnSentence(zh, key, '公司 中转站'), '公司 中转站的余额用完了', 'the space inside a name is the person\'s own');
  for (const name of Object.keys(words('en-US')).filter(one => one.startsWith('error.turn.') && words('en-US')[one].includes('{{provider}}'))) {
    const unnamed = turnSentence(en, name, '');
    assert.ok(!/\S The provider/.test(unnamed) && !/ {2}/.test(unnamed), name + ': ' + unnamed);
  }
});

test('a thread without a name is called the same in every list', async () => {
  const { groupStewardDecisions } = await load('steward-decisions.js');
  const [group] = groupStewardDecisions([{ sessionId: 's', title: 'New session' }]);
  assert.notEqual(group.title, 'New session');
});

test('a request without a name does not repeat its heading', async () => {
  const { repeatsHeading } = await load('steward-decisions.js');
  assert.equal(repeatsHeading({ title: 'New session' }, '未命名线程', '未命名线程'), true);
  assert.equal(repeatsHeading({ title: '周报' }, '未命名线程', '未命名线程'), false);
});

test('one answer carries at most two thousand older threads', () => {
  const { functionBlock, constBlock } = require('../lib/source-slice.js');
  const src = fs.readFileSync(path.resolve(pub, '../src/13d-core-domain-routes.js'), 'utf8');
  assert.match(constBlock(src, 'MISSION_OLDER_MAX'), /= 2000;/);
  assert.match(functionBlock(src, 'handleMissionsApiRoutes'), /Math\.min\(MISSION_OLDER_MAX, /);
});
