'use strict';
// The search thread runs from a text. Ruyi.exe keeps no function sources, so a function embedded in that text breaks
// the thread there while every test with node.exe passes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { functionBlock } = require('../lib/source-slice');

const SRC = path.join(__dirname, '../../ruyi-workbench/app/src');
const native = fs.readFileSync(path.join(SRC, '11-native-tools.js'), 'utf8').replace(/\r\n/g, '\n');

test('worker sources are plain text without embedded values', () => {
  let seen = 0;
  for (const name of fs.readdirSync(SRC).filter(f => f.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(SRC, name), 'utf8');
    for (const part of source.split(/const [A-Z_]*WORKER_S(?:RC|OURCE) = `/).slice(1)) {
      const text = part.slice(0, part.search(/(?<!\\)`/));
      seen++;
      assert.ok(!/(?<!\\)\$\{/.test(text), name + ' embeds a value into a worker source');
    }
  }
  assert.ok(seen >= 2);
});

test('the search thread cuts long lines as the main program does', () => {
  const own = functionBlock(native, 'searchLineWindow');
  const copy = native.slice(native.indexOf('const REGEX_SCAN_WORKER_SRC'));
  const run = source => vm.runInNewContext('(' + source + ')');
  const [a, b] = [run(own), run(functionBlock(copy, 'searchLineWindow'))];
  for (const [line, at] of [['short', 2], ['x'.repeat(500), 499], ['x'.repeat(501), 0], ['y'.repeat(3000), 1500], ['z'.repeat(3000), 2999]]) {
    assert.deepEqual({ ...a(line, at) }, { ...b(line, at) });
  }
});

test('a search thread that stops early is an error, not an empty answer', () => {
  const body = functionBlock(native, 'regexScanFilesBounded');
  assert.match(body, /worker\.on\('exit', \(\) => finish\(\{ error:/);
  assert.match(functionBlock(native, 'searchFileContentJs'), /if \(scan\.error\) throw new Error/);
});
