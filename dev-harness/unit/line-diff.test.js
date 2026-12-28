'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { lineDiff, ranges, wordDiff } = require('../../ruyi-workbench/app/public/js/line-diff.js');

function verify(diff) {
  const { left, right, edits, addedTotal, removedTotal } = diff;
  let a = 0, b = 0, kept = 0;
  for (const change of edits) {
    assert.ok(change.a >= a && change.b >= b);
    assert.ok(change.removed || change.added);
    assert.deepEqual(left.slice(a, change.a), right.slice(b, change.b));
    kept += change.a - a;
    a = change.a + change.removed;
    b = change.b + change.added;
  }
  assert.deepEqual(left.slice(a), right.slice(b));
  kept += left.length - a;
  assert.deepEqual([removedTotal, addedTotal], [left.length - kept, right.length - kept]);
  return kept;
}

test('Myers keeps a longest common subsequence even with duplicate lines and asymmetric inputs', () => {
  const all = [''];
  for (let i = 1; i < 64; i++) all.push(i.toString(2).slice(1));
  for (const a of all) for (const b of all) {
    let prev = Array(b.length + 1).fill(0);
    for (const x of a) {
      const row = [0];
      for (let j = 0; j < b.length; j++) row.push(x === b[j] ? prev[j] + 1 : Math.max(prev[j+1], row[j]));
      prev = row;
    }
    const d = lineDiff([...a].join('\n'), [...b].join('\n'), () => 0);
    assert.equal(verify(d), prev.at(-1), JSON.stringify([a, b]));
  }
});

test('apply the edits to the original text, including mixed endings and interrupted searches', () => {
  let seed = 0x8735, interrupted = 0;
  function random(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(n * seed / 2**32);
  }
  const file = () => Array.from({ length:random(32) }, () =>
    ['', 'x', '重复', '🎨', 'a\t ', '\r', 'x'][random(7)] + (random(3) ? '\n' : '\r\n')
  ).join('').replace(/\r?\n$/, random(3) ? '$&' : '');
  for (let i = 0; i < 10000; i++) {
    const before = file(), after = file();
    let budget = i % 2 ? Infinity : 1 + random(40);
    const d = lineDiff(before, after, () => budget-- > 0 ? 0 : 60);
    if (d.timedOut) interrupted++;
    verify(d);
    const rows = before ? before.split(/\r?\n/) : [];
    if (before.endsWith('\n')) rows.pop();
    for (const { a, b, added, removed } of d.edits.slice().reverse()) {
      rows.splice(a, removed, ...d.right.slice(b, b+added));
    }
    assert.equal(rows.length, d.endings.length);
    const result = rows.map((row, j) => row + ['', '\n', '\r\n'][d.endings[j]]).join('');
    assert.equal(result, after, 'pair ' + i);
  }
  assert.ok(interrupted > 0 && interrupted < 5000);
});

test('sparse changes in 50,000 lines keep the middle and fold all but three lines on each side', () => {
  const a = Array.from({length:50000}, (_, i) => String(i)), b = a.slice();
  b[10] = 'first'; b[25000] = 'second'; b[49990] = 'third';
  const d = lineDiff(a.join('\n'), b.join('\n'), () => 0);
  assert.equal(verify(d), 49997);
  assert.equal(d.timedOut, false);
  const blocks = [...ranges(d)];
  assert.deepEqual(blocks.filter(x => x.kind === 'fold').map(x => x.count), [7, 24983, 24983, 6]);
  assert.deepEqual(blocks.filter(x => x.kind === 'ctx').map(x => x.count), Array(6).fill(3));
  const near = lineDiff('a\n1\n2\n3\n4\n5\n6\nb', 'c\n1\n2\n3\n4\n5\n6\nd');
  assert.deepEqual([...ranges(near)].map(x => x.kind), ['del', 'add', 'ctx', 'del', 'add']);
});

test('expired search retains common ends and reports one unresolved replacement', () => {
  const side = s => ['head', ...Array.from({length:5000}, (_, i) => s+i), 'tail'].join('\n');
  let now = 0;
  const d = lineDiff(side('a'), side('b'), () => now++ * 61);
  assert.equal(d.timedOut, true);
  assert.deepEqual(d.edits, [{a:1,b:1,removed:5000,added:5000}]);
  assert.equal(verify(d), 2);
  // Interrupt a subtree after the first replacement has already been emitted.
  let calls = 0;
  const partial = lineDiff('head\na\nb\nc\nd\ne\nf\ng\ntail', 'head\nz\nb\nc\ny\ne\nf\nx\ntail', () => calls++ >= 9 ? 60 : 0);
  assert.equal(partial.timedOut, true);
  assert.deepEqual(partial.edits, [{a:1,b:1,removed:1,added:1}, {a:4,b:4,removed:4,added:4}]);
  assert.equal(verify(partial), 4);
});

test('an insertion at the top keeps three following context lines on both sides', () => {
  const text = 'a\nb\nc\nd\ne';
  assert.deepEqual([...ranges(lineDiff(text, 'inserted\n'+text))].slice(1), [
    {kind:'ctx', a:0, b:1, count:3}, {kind:'fold', a:3, b:4, count:2},
  ]);
});

test('a single hidden context line is shown instead of a fold bar', () => {
  const before = 'a0\na1\na2\na3\nx\nc0\nc1\nc2\nc3\nc4\nc5\nc6\ny\nz0\nz1\nz2\nz3';
  const after = 'a0\na1\na2\na3\nX\nc0\nc1\nc2\nc3\nc4\nc5\nc6\nY\nz0\nz1\nz2\nz3';
  assert.deepEqual([...ranges(lineDiff(before, after))], [
    {kind:'ctx', a:0, b:0, count:4},
    {kind:'del', a:4, b:4, count:1, pairs:1}, {kind:'add', a:4, b:4, count:1, pairs:1},
    {kind:'ctx', a:5, b:5, count:7},
    {kind:'del', a:12, b:12, count:1, pairs:1}, {kind:'add', a:12, b:12, count:1, pairs:1},
    {kind:'ctx', a:13, b:13, count:4},
  ]);
  const wider = before.replace('c6\ny', 'c6\nc7\ny'), widerAfter = after.replace('c6\nY', 'c6\nc7\nY');
  assert.deepEqual([...ranges(lineDiff(wider, widerAfter))].filter(x => x.kind === 'fold'), [
    {kind:'fold', a:8, b:8, count:2},
  ]);
});

test('line endings, empty files and genuine trailing blank lines are distinct', () => {
  const d = lineDiff('a\r\nb\r\n', 'a\nb\n');
  assert.ok(d.eol);
  assert.deepEqual([d.eolFrom, d.eolTo], ['CRLF', 'LF']);
  const rev = lineDiff('a\nb\n', 'a\r\nb\r\n');
  assert.deepEqual([rev.eolFrom, rev.eolTo], ['LF', 'CRLF']);
  const mixed = lineDiff('a\r\nb\n', 'a\nb\n');
  assert.ok(mixed.eol && mixed.eolFrom === '' && mixed.eolTo === 'LF');
  assert.equal(d.eof, 0);
  assert.deepEqual(d.edits, []);
  assert.equal(lineDiff('a', 'a\n').eof, 1);
  assert.equal(lineDiff('a\r\n', 'a').eof, -1);
  assert.equal(lineDiff('', '\n').addedTotal, 1);
  assert.equal(lineDiff('a\n\n', 'a\n').removedTotal, 1);
  assert.equal(lineDiff('a\n', 'a\n').eol, false);
  assert.equal(lineDiff('a\r\nold', 'a\nnew').eol, true);
  assert.equal(lineDiff('old\r\n', 'new\n').eol, true);
  assert.equal(lineDiff('a\nb\r\n', 'extra\na\nb\r\n').eol, false);
  assert.equal(lineDiff('a\r\nb', 'a\r\nb\n').eol, false);
});

test('word marks respect Han boundaries, Unicode words, the one-third threshold and long lines', () => {
  const changed = parts => parts.filter(p => p.changed).map(p => p.text);
  const pair = wordDiff('旧文件 café à 中文', '新文件 tea à 中文');
  assert.deepEqual(pair.map(changed), [['旧','café'],['新','tea']]);
  assert.deepEqual(wordDiff('甲乙丙','甲丁戊').map(changed), [['乙丙'],['丁戊']]);
  assert.equal(wordDiff('甲乙丙丁','甲戊己庚'), null);
  assert.equal(wordDiff('prefixA','prefixB'), null);
  assert.deepEqual(wordDiff('文'.repeat(300)+'甲','文'.repeat(300)+'乙').map(changed), [['甲'],['乙']]);
  assert.equal(wordDiff('x'.repeat(250000), 'x'.repeat(250000)+'y'), null);
  const spaces = wordDiff('\ttext  ', '\ttext \t');
  assert.deepEqual(spaces.map(changed), [[' '],['\t']]);
  assert.deepEqual(spaces.map(p => p.map(q => q.text).join('')), ['\ttext  ','\ttext \t']);
  const controls = ['one\r二\u2028a', 'one\r二\u2028b'];
  assert.deepEqual(wordDiff(...controls).map(p => p.map(q => q.text).join('')), controls);
});

test('whitespace-only replacements below one third expose the whitespace without word marks', () => {
  const parts = wordDiff('\t', '    ');
  assert.deepEqual(parts.map(p => p.filter(q => q.whitespace).map(q => q.text)), [['\t'],['    ']]);
  assert.ok(parts.flat().every(p => !p.changed));
});
