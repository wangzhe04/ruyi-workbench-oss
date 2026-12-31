'use strict';
// A short text of a thread is shown as plain text on the steward's page: the marks of Markdown do not belong in it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/util.js')).href);

test('the marks of Markdown go, the words stay, on one line', async () => {
  const { plainMarks } = await load();
  assert.equal(plainMarks('**三季度销售额 1,633 万元，环比增长 0.4%。** 三张表共 120 笔'), '三季度销售额 1,633 万元，环比增长 0.4%。 三张表共 120 笔');
  assert.equal(plainMarks('## 结论\n- 见 [清单](./a.md)\n> `a.csv` *很*要紧\n| 城市 | 额 |\n| --- | ---: |\n| 上海 | 4 |'), '结论 见 清单 a.csv 很要紧 城市 额 上海 4');
  assert.equal(plainMarks('说到一半 **三季度销售额'), '说到一半 三季度销售额', 'a text cut in the middle leaves no lone mark');
});

test('what only looks like a mark stays', async () => {
  const { plainMarks } = await load();
  for (const words of ['删除 src/**/*.js', '3*4*5 与 2 * 3', 'my_file_name.md', 'C# 与 a-b', '1. 第一步']) assert.equal(plainMarks(words), words);
  assert.equal(plainMarks(undefined), '');
});
