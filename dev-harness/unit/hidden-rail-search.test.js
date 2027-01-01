'use strict';

// A word left in the search of the list is given up when that field is not in sight (a narrow window). Whether it is in sight is asked only when there is a word in it: asking makes the
// browser lay out the page at once, and this stands in the way of every thread that is opened (4.0: 8 of the 37 ms after the click).
const { test } = require('node:test'), assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage();

test('no word in the search: nobody asks where the field stands', async () => {
  const { hiddenRailSearch, dropHiddenSearch } = await page.load('util.js');
  assert.equal(hiddenRailSearch(), null, 'a page without that field');
  const box = page.add('input', 'sessionSearch'); let asked = 0, seen = false, told = 0;
  box.getClientRects = () => { asked += 1; return seen ? [{}] : []; }; box.addEventListener('input', () => { told += 1; });
  assert.equal(dropHiddenSearch(), false); assert.equal(asked, 0);
  box.value = 'words'; seen = true; assert.equal(dropHiddenSearch(), false); assert.deepEqual([box.value, told], ['words', 0], 'it is in sight, and stays');
  seen = false; assert.equal(hiddenRailSearch(), box); assert.equal(dropHiddenSearch(), true); assert.deepEqual([box.value, told], ['', 1]);
});
