'use strict';

// What is cut with "…" for want of room says all of it when one points at it, and nothing else gets a hint (4.0, new look).
const { before, test } = require('node:test'), assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage(), { document } = page;
let sayWhole, createMoves;
before(async () => { ({ sayWhole } = await page.load('look-cut.js')); ({ createMoves } = await page.load('look-moves.js')); });

test('a cut text says all of it under the hand, and the hint goes with the hand', () => {
  const moves = createMoves(document), ellipsis = new Set();
  sayWhole(moves, document, node => ({ textOverflow: ellipsis.has(node) ? 'ellipsis' : 'clip' }));
  const line = page.add('button'), name = page.add('span', '', '', line), icon = page.add('i', '', '', name), other = page.add('p');
  name.append('A very  long\n name of a thread'); other.append('short');
  const room = (node, has, needs) => { Object.defineProperty(node, 'clientWidth', { value: has, configurable: true }); Object.defineProperty(node, 'scrollWidth', { value: needs, configurable: true }); };
  const over = node => page.fire(node, 'mouseover'), hints = () => [line, name, icon, other].map(node => node.getAttribute('title'));
  for (const node of [line, icon, other]) room(node, 100, 100);
  ellipsis.add(name); room(name, 100, 240);
  over(icon); assert.deepEqual(hints(), [null, 'A very long name of a thread', null, null], 'also when something inside of it is under the hand');
  over(other); assert.deepEqual(hints(), [null, null, null, null]);
  room(name, 240, 240); over(name); assert.deepEqual(hints(), [null, null, null, null], 'all of it is there to read');
  room(name, 100, 240); ellipsis.delete(name); over(name); assert.deepEqual(hints(), [null, null, null, null], 'it scrolls, or goes on in the next line');
  ellipsis.add(name); name.setAttribute('title', 'its own'); over(name); over(other); assert.equal(name.getAttribute('title'), 'its own'); name.removeAttribute('title');
  other.dataset.name = 'the whole name of the file.txt'; over(other); assert.equal(other.getAttribute('title'), 'the whole name of the file.txt', 'the middle was taken out of it');
  over(name); page.fire(name, 'mouseout', { relatedTarget: other }); assert.ok(name.getAttribute('title')); page.fire(name, 'mouseout', { relatedTarget: null }); assert.deepEqual(hints(), [null, null, null, null], 'the hand leaves the window');
  over(name); name.setAttribute('title', 'somebody else\'s'); over(line); assert.equal(name.getAttribute('title'), 'somebody else\'s'); name.removeAttribute('title');
  over(line); over(name); moves.back(); assert.deepEqual(hints(), [null, null, null, null], 'the old page gets its nodes as they were');
  over(name); assert.deepEqual(hints(), [null, null, null, null]);
});
