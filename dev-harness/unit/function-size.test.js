'use strict';
// 超长函数只减不增（dev-harness/function-size.js）。三个月里改得最多的函数有 3,125 行；没有这道门，拆分会一边减一边涨。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { LIMIT, SLACK, functionsOf, measure, readCaps, problems, measureTurn, readTurnCaps, turnProblems } = require('../function-size.js');

test('no function grows beyond its cap and no new one passes the limit', () => {
  assert.deepEqual(problems(measure(), readCaps()), []);
});

test('the turn: no new let at its own level, and nobody new who writes a shared value', () => {
  assert.deepEqual(turnProblems(measureTurn(), readTurnCaps()), []);
  const caps = { lets: 2, writers: { 'end.ok': 1 } };
  assert.deepEqual(turnProblems({ lets: 2, writers: { 'end.ok': ['a'] } }, caps), []);
  assert.match(turnProblems({ lets: 3, writers: {} }, caps).join(), /let 从 2 个涨到 3 个/);
  assert.match(turnProblems({ lets: 1, writers: { 'end.ok': ['a', 'b'], 'said.text': ['c'] } }, caps).join('\n'), /end\.ok 从 1 .* 2 个：a、b\nsaid\.text 从 0 .* 1 个：c/);
});

test('the turn: what counts as a let of its own and as writing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-size-')), first = path.join(root, '09.js'), part = path.join(root, '12c.js');
  fs.writeFileSync(first, `function other() { const end = {}; end.ok = 1; }
async function runOpenAiTurn() {
  let a = f(1, 2), b, { c, d: e } = { c: 1 }, g = x => { let not = 1; return not; };
  for (let i = 0; i < 2; i++) { let inner = i; }
  const stop = () => { end.ok = false; box.end.ok = 1; if (end.error === 'x') return; };
  said.text += 'x'; said.step.text = 'y'; end.ok = true; list.push(said.last);
}
`);
  fs.writeFileSync(part, "function send() {\n  route.provider = 1; end.ok = false;\n}\n");
  try {
    const { lets, writers } = measureTurn([first, part]);
    assert.equal(lets, 5);
    assert.deepEqual(writers, { 'end.ok': ['stop (09.js:5)', 'runOpenAiTurn (09.js:6)', 'send (12c.js:2)'], 'said.text': ['runOpenAiTurn (09.js:6)'], 'said.step': ['runOpenAiTurn (09.js:6)'], 'route.provider': ['send (12c.js:2)'] });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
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
