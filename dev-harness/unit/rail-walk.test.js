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

test('a thread that came with a later part lies under "earlier", however few stand on top', async () => {
  const { keepPlaces } = await load('rail-rows.js');
  const task = (id, more = {}) => ({ missionId: id, updatedAt: new Date(NOW - DAY).toISOString(), rows: [], ...more });
  const first = keepPlaces(null, [task('a'), task('o', { older: true })], NOW);
  assert.deepEqual([...first.earlier], ['o']);
  const next = keepPlaces(first, [task('a'), task('o', { older: true }), task('p', { older: true })], NOW);
  assert.deepEqual([...next.earlier].sort(), ['o', 'p']);
});

test('what was asked for stays asked for; a thread is asked for by name once', async () => {
  const { createOlder, OLDER_PART } = await load('rail-rows.js');
  const older = createOlder();
  assert.equal(older.query(), '');
  older.told(78);
  assert.equal(older.left(), 78);
  older.more(); older.more();
  assert.equal(older.query(), '&older=' + 2 * OLDER_PART);
  assert.deepEqual([older.keep('s1'), older.keep('s1'), older.keep('')], [true, false, false]);
  assert.equal(older.query(), `&older=${2 * OLDER_PART}&with=s1`);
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
  const lines = searchLines({ el, t }, { snippet: '上个月的铜价按均价算', reference: { snippetStart: 100, matchStart: 104, matchEnd: 106 } }, '', row, '铜价');
  assert.equal(lines.length, 1);
  assert.match(read(lines[0]), /^财务 · (2026\/)?3\/5 · 上个月的铜价按均价算$/);
  assert.deepEqual(marks(lines[0]), ['铜价']);
  const named = searchLines({ el, t }, { snippet: '九月周报' }, '', row, '周报');
  assert.match(read(named[0]), /^财务 · (2026\/)?3\/5$/);
  assert.deepEqual(marks(named[0]), []);
  assert.deepEqual(excerptParts({ snippet: '前面的话很长很长很长很长很长铜价在后面' }, '铜价'), ['…很长很长', '铜价', '在后面']);
});

test('while the index is being built and nothing is found yet, one sentence says how far it is', async () => {
  const { sessionSearchNotices } = await load('session-search-state.js');
  const coverage = { complete: false, phase: 'building', indexedSessions: 40, sessions: 129 };
  const none = sessionSearchNotices({ loading: true, results: [], coverage });
  assert.deepEqual(none.map(one => one.key), ['session.searchIndexing']);
  assert.equal(translate('zh-CN')(none[0].key, none[0].params), '暂时没找到，正在建索引（40 / 129）。');
  assert.deepEqual(sessionSearchNotices({ lexicalPreview: true, results: [], coverage }).map(one => one.key), ['session.searchIndexing'], 'the same after the keyword pass found nothing');
  assert.deepEqual(sessionSearchNotices({ loading: true, results: [{ id: 'a' }], coverage }).map(one => one.key), ['session.searchPreparingCoverage']);
});

test('a failure sentence names the service, and reads right without a name', async () => {
  const { turnSentence } = await load('turn-error.js');
  const zh = translate('zh-CN'), en = translate('en-US'), key = 'error.turn.credit.title';
  assert.equal(turnSentence(zh, key, '公司中转站'), '公司中转站的余额用完了');
  assert.equal(turnSentence(zh, key, ''), '服务商的余额用完了');
  assert.ok(turnSentence(zh, key, 'DeepSeek').startsWith('DeepSeek '), 'a Latin name keeps its space');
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
