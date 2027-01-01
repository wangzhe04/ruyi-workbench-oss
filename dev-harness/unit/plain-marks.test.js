'use strict';
// A short text of a thread is shown as plain text on the steward's page: the marks of Markdown do not belong in it. What the person decides by (a file, a
// command, a path) is not text of a model and stays letter by letter.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({}), load = () => page.load('util.js');

test('the marks of Markdown go, the words stay, on one line', async () => {
  const { plainMarks } = await load();
  assert.equal(plainMarks('**三季度销售额 1,633 万元，环比增长 0.4%。** 三张表共 120 笔'), '三季度销售额 1,633 万元，环比增长 0.4%。 三张表共 120 笔');
  assert.equal(plainMarks('## 结论\n- 见 [清单](./a.md)\n> `a.csv` *很*要紧\n| 城市 | 额 |\n| --- | ---: |\n| 上海 | 4 |'), '结论 见 清单 a.csv 很要紧 城市 额 上海 4');
  assert.equal(plainMarks('说到一半 **三季度销售额'), '说到一半 三季度销售额', 'a text cut in the middle leaves no lone mark');
});

test('what only looks like a mark stays', async () => {
  const { plainMarks } = await load();
  for (const words of ['删除 src/**/*.js', '3*4*5 与 2 * 3', 'my_file_name.md', 'C# 与 a-b', '1. 第一步',
    '要删掉「__init__.py」', '__init__.py', '__main__', '看 __dirname 与 __filename 两个', '要写入「a__old__b.txt」，共 1 行', '*重要*.txt', '要删掉「*重要*.txt」', '__重要__.txt',
    'C:\\proj\\__tests__\\x.js', 'C:\\a\\*b*\\c', '**/*.js, **/*.ts', 'node_modules/** 与 dist/**', '见 *.log 和 a*',
    'def f(**kwargs)', '**kwargs', 'f(**a, **b)', 'x**2 + y**2', '2**3**4', 'a**b**c', 'handlers[name](event)', '报告[终稿](1).docx', '~/x~~y']) assert.equal(plainMarks(words), words);
  assert.equal(plainMarks(undefined), '');
});

test('what stands in back quotes is a name or a command: the quotes go, nothing in them', async () => {
  const { plainMarks } = await load();
  assert.equal(plainMarks('**`__init__.py`** 已改，`*重要*.txt` 留着，跑 `rm **/*.log`'), '__init__.py 已改，*重要*.txt 留着，跑 rm **/*.log');
  assert.equal(plainMarks('```js\nconst a = __b__;\n  c(**d);\n```\n**后面**'), 'const a = __b__; c(**d); 后面');
  assert.equal(plainMarks('共**120**笔，***很重要***，~~旧的~~新的，__重要的事__，先办'), '共120笔，很重要，旧的新的，重要的事，先办');
});

test('marks that touch a Latin word, a bracket or the next pair go as well, and never one of a pair alone', async () => {
  const { plainMarks } = await load();
  for (const [words, shown] of [['用 React**重写**了', '用 React重写了'], ['**Kimi**/**Claude** 都行', 'Kimi/Claude 都行'], ['**12 元**/月', '12 元/月'], ['第(1)**要紧**', '第(1)要紧'], ['Done.**下一步**：看结果', 'Done.下一步：看结果'],
    ['结果 **未完', '结果 未完'], ['v2.**Q1**：看', 'v2.**Q1**：看'], ['rm a**重要**.log', 'rm a**重要**.log'], ['x**2 和 y**2', 'x**2 和 y**2']]) assert.equal(plainMarks(words), shown);
});

test('a long line costs no time worth speaking of', async () => {
  const { plainMarks } = await load();
  for (const words of ['-'.repeat(1500) + 'x', '**中 '.repeat(8000), '*中 '.repeat(8000), 'a**中 '.repeat(8000), '**a**/'.repeat(8000), ' __中'.repeat(8000), '['.repeat(20000), '[a]('.repeat(8000), '`a ``b '.repeat(8000), '| '.repeat(20000) + 'x', '```\n'.repeat(8000), '>'.repeat(20000)]) {
    const from = performance.now(); plainMarks(words);
    assert.ok(performance.now() - from < 1000, words.slice(0, 8));
  }
});

// Every place that shows such a text: the knock, the page of the return in both looks.
const NAMES = ['要删掉「__init__.py」吗？', '要写入「*重要*.txt」', '要运行「echo **重要** `date` > [a](b.txt)」'];   // the last one would lose its marks as prose
test('a request for permission keeps its file names wherever it is shown, the words of a model lose their marks', async () => {
  const { initI18n, t } = await page.load('i18n.js'); await initI18n('zh-CN');
  const { createKnock } = await page.load('look-knock.js'), { rowNews } = await page.load('rail-rows.js');
  const knock = createKnock({ on: () => true, place: () => null, redraw() {} });
  const says = (mark, more, activity = '') => { rowNews.hear([{ sessionId: 's', title: 'S', ...more }], () => ({ mark, need: mark === 'wait', word: '', activity })); return knock.rows()[0].says; };
  const { plainMarks } = await load(); assert.notEqual(plainMarks(NAMES.at(-1)), NAMES.at(-1));
  for (const words of NAMES) assert.equal(says('wait', { asksYou: { kind: 'permission', text: words } }), words);
  assert.match(says('wait', { asksYou: { kind: 'permission', toolName: 'file_write', target: '__init__.py', text: 'x' } }), /__init__\.py/);
  assert.equal(says('wait', { asksYou: { kind: 'question', text: '用 **哪一天** 的？' } }), '用 哪一天 的？');
  assert.equal(says('done', { lastSay: '**写好了**，放在 `__init__.py`' }), '写好了，放在 __init__.py');
  assert.equal(says('run', {}, '正在写入 *重要*.txt'), '正在写入 *重要*.txt');

  const { pendingWords, awayReport } = await page.load('steward-away.js');
  const pending = [...NAMES.map(summary => ({ type: 'permission', summary })), { type: 'question', summary: '用 **哪一天** 的？' }];
  assert.deepEqual(pending.map(pendingWords), [...NAMES, '用 哪一天 的？']);
  const old = awayReport({ away: null, pending: pending.map((row, i) => ({ ...row, sessionId: 's' + i, title: 'T' + i })) }, { t, open() {} }).textContent;
  for (const words of [...NAMES, '用 哪一天 的？']) assert.ok(old.includes(words), old);

  const { rowChoice, returnGroups } = await page.load('look-return.js');
  const wordsOf = title => ({ kind: 'delete', names: [{ name: 'a' }], title, notes: [] });
  for (const title of NAMES) assert.equal(rowChoice({ type: 'permission', payload: { toolName: 'file_delete', input: {} } }, { wordsOf: () => wordsOf(title) }).words, title);
  const [, , , over] = returnGroups({ pending: [], away: { threads: [{ sessionId: 'a', state: 'done', said: '**写好了** `__init__.py`' }] } }, [], [], Date.now());
  assert.equal(over[0].said, '写好了 __init__.py');
});

test('the page of the return shows a request whose card is not there yet letter by letter', async () => {
  const { initI18n } = await page.load('i18n.js'); await initI18n('zh-CN');
  const { createReturnSeat, presentReturn } = await page.load('look-return.js');
  for (const [type, summary, shown] of [...NAMES.map(words => ['permission', words, words]), ['question', '用 **哪一天** 的？', '用 哪一天 的？']]) {
    const feed = page.add('div', '', 'steward-feed'), row = page.add('div', '', 'steward-msg', feed);
    page.add('section', '', 'steward-away', row);
    const seat = createReturnSeat({ cards: {}, rows: () => [], redraw() {}, waitTime: () => '', settled: () => false, select() {} });
    presentReturn(row, { pending: [{ sessionId: 's', interventionId: 'p', title: 'S', type, summary, requestedAt: new Date().toISOString() }], threads: [] }, () => {}, true);
    seat.paint([]);
    assert.ok(row.textContent.includes(shown), row.textContent);
    feed.remove();
  }
});
