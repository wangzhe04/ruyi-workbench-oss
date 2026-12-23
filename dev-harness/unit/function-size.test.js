'use strict';
// 超长函数只减不增（dev-harness/function-size.js）。三个月里改得最多的函数有 3,125 行；没有这道门，拆分会一边减一边涨。
const test = require('node:test');
const assert = require('node:assert/strict');
const { LIMIT, SLACK, functionsOf, measure, readCaps, problems } = require('../function-size.js');

test('no function grows beyond its cap and no new one passes the limit', () => {
  assert.deepEqual(problems(measure(), readCaps()), []);
});

test('the rule: new long ones, growth, a cap left too high and a stale entry are named', () => {
  const caps = { 'a#f': 500 }, says = now => problems(now, caps).join('\n');
  assert.equal(says({ 'a#f': 500 }), ''); assert.equal(says({ 'a#f': 500 - SLACK }), '');
  assert.match(says({ 'a#f': 501 }), /涨到 501 行/);
  assert.match(says({ 'a#f': 499 - SLACK }), /降低登记值/);
  assert.match(says({ 'a#f': 500, 'b#g': LIMIT + 1 }), /b#g 有 301 行：新函数不许超过/);
  assert.match(says({}), /a#f 已经不超过 300 行或不在了/);
});

test('the scanner: names, comments, and closures that only wrap a module', () => {
  const rows = text => functionsOf(text).map(f => [f.name, f.lines]);
  assert.deepEqual(rows('function a(x = {}) {\n  // why\n\n  /* long\n   * note */\n  return x;\n}\n'), [['a', 3]]);
  assert.deepEqual(rows('const b = async (x) => {\n  return x;\n};\nconst c = y => {\n  y();\n};\n'), [['b', 3], ['c', 3]]);
  assert.deepEqual(rows('const o = {\n  m(a) {\n    if (a) {\n      a();\n    }\n  },\n  n: function () {\n  },\n};\n'), [['m', 5], ['n', 2]]);
  assert.deepEqual(rows('list.forEach(x => {\n  x();\n});\n'), [['anonymous', 3]]);
  // 立即执行的外壳不算，里面的函数照算。
  assert.deepEqual(rows('const M = (() => {\n  function inner() {\n    return 1;\n  }\n  return { inner };\n})();\n'), [['inner', 3]]);
  assert.deepEqual(rows('const M = (function (api) {\n  return api;\n})(1);\n'), []);
  // 模板字符串的内容是代码，字符串和正则里的括号不是。
  assert.deepEqual(rows('function t() {\n  const s = `\n    // not a comment {\n  `;\n  return s + "{" + /[{]/.source;\n}\n'), [['t', 5]]);
});
